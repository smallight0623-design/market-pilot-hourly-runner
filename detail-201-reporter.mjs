import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {gunzipSync} from 'node:zlib';
import {S3Client, GetObjectCommand, PutObjectCommand} from '@aws-sdk/client-s3';
import {detail201Kind, detail201Report} from './detail-201-observation.mjs';

const env = process.env;
const repo = 'smallight0623-design/market-pilot-hourly-runner';
const runId = env.HEALTH_TARGET_RUN_ID;
assert(env.GITHUB_ACTIONS === 'true' && env.GITHUB_REPOSITORY === repo && /^\d+$/.test(runId ?? ''));
const response = await fetch('https://api.github.com/repos/' + repo + '/actions/runs/' + runId, {
  headers: {Authorization: 'Bearer ' + env.GITHUB_TOKEN, 'User-Agent': 'market-detail-observer'},
  signal: AbortSignal.timeout(20_000)
});
assert(response.ok, 'detail_observer_run_lookup');
const run = await response.json();
assert.equal(run.path, '.github/workflows/hourly-push.yml');
assert.equal(run.status, 'completed');
assert(Number.isSafeInteger(run.run_attempt) && run.run_attempt > 0);
const slot = /^hourly \/ (\d{4}-\d\d-\d\dT\d\d:(?:00|30):00\.000Z) \/ cron-\d+$/.exec(run.display_title)?.[1];
if (!slot) {
  console.log('Detail observation skipped for a non-scheduled run.');
  process.exit(0);
}

const endpoint = new URL(env.R2_ENDPOINT);
assert(endpoint.protocol === 'https:' && /^[a-f0-9]{32}\.r2\.cloudflarestorage\.com$/.test(endpoint.hostname) &&
  endpoint.pathname === '/' && !endpoint.search && !endpoint.hash && !endpoint.username && !endpoint.password);
const client = new S3Client({
  endpoint: endpoint.origin, region: 'auto', forcePathStyle: true, maxAttempts: 3,
  credentials: {accessKeyId: env.R2_ACCESS_KEY_ID, secretAccessKey: env.R2_SECRET_ACCESS_KEY},
  requestHandler: {requestTimeout: 20_000, connectionTimeout: 10_000}
});
const Bucket = 'market-pilot-state-trial';
const prefix = 'i015-trial/hourly-live-v1/';
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const validHash = hash => /^[a-f0-9]{64}$/.test(hash ?? '');

async function readObject(key, limit, hash) {
  const result = await client.send(new GetObjectCommand({Bucket, Key: prefix + key}));
  assert(result.ContentLength <= limit, 'detail_observer_read_limit');
  const bytes = Buffer.from(await result.Body.transformToByteArray());
  assert(bytes.length <= limit, 'detail_observer_read_limit');
  if (hash) assert.equal(sha(bytes), hash, 'detail_observer_state_checksum');
  return bytes;
}

try {
  const head = JSON.parse(await readObject('HEAD.json', 4096));
  assert(Number.isSafeInteger(head.revision) && validHash(head.hash));
  const bytes = await readObject('revisions/' + head.revision + '-' + head.hash + '.json', 32 * 1024 * 1024, head.hash);
  const root = JSON.parse(bytes[0] === 31 ? gunzipSync(bytes, {maxOutputLength: 32 * 1024 * 1024}) : bytes);
  const state = root.data.metadata.hourly;
  const buckets = new Set(Object.values(state.freeDetailRequests ?? {}).filter(detail201Kind).map(row => sha(row.id)[0]));
  const candidates = {...state.candidates};
  const segments = (root.snapshotSegments ?? []).filter(segment => segment.table === 'candidates' && buckets.has(segment.bucket));
  for (let index = 0; index < segments.length; index += 4) {
    const pages = await Promise.all(segments.slice(index, index + 4).map(async segment => {
      assert(validHash(segment.hash));
      const data = await readObject('blobs/' + segment.hash + '.blob', 5 * 1024 * 1024, segment.hash);
      return JSON.parse(gunzipSync(data, {maxOutputLength: 16 * 1024 * 1024}));
    }));
    for (const page of pages) Object.assign(candidates, page);
  }
  const report = detail201Report({
    run, slot, collection: state.collectionRuns?.[slot], receipts: state.freeDetailRequests, candidates,
    observedAt: new Date().toISOString()
  });
  const object = {Bucket, Key: prefix + 'diagnostics/detail-201-v1/runs/' + runId + '/' + run.run_attempt + '.json'};
  try {
    await client.send(new PutObjectCommand({
      ...object, Body: JSON.stringify({...report, stateRevision: head.revision}), ContentType: 'application/json', IfNoneMatch: '*'
    }));
  } catch (error) {
    if (error.$metadata?.httpStatusCode !== 412) throw error;
    const saved = JSON.parse(await readObject(object.Key.slice(prefix.length), 2 * 1024 * 1024));
    assert.equal(saved.runId, runId, 'detail_observer_existing_run');
    assert.equal(saved.runAttempt, run.run_attempt, 'detail_observer_existing_attempt');
    assert.equal(saved.slot, slot, 'detail_observer_existing_slot');
  }
  console.log('Private detail observation saved for formal run ' + runId + '.');
} finally {
  client.destroy();
}
