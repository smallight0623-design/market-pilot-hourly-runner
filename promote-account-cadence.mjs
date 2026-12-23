import fs from 'node:fs/promises';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {S3Client,GetObjectCommand} from '@aws-sdk/client-s3';
import {downloadBundle} from './bootstrap.mjs';
import {promotionSteps} from './promotion-policy.mjs';
import {R2Transport} from './app/cloud-state/r2-transport.mjs';
import {ObjectSnapshotStore} from './app/cloud-state/object-store.mjs';
import {digest} from './app/cloud-state/storage.mjs';
import {readVersion,rebindRelease} from './app/configuration/versions.mjs';

const e=process.env,p=JSON.parse(await fs.readFile('half-hour-deployment-plan.json')),rollback=e.PROMOTION_MODE==='rollback';
const sha=b=>createHash('sha256').update(b).digest('hex');
assert(['promote','rollback'].includes(e.PROMOTION_MODE));assert.equal(e.GITHUB_REPOSITORY,'smallight0623-design/market-pilot-hourly-runner');assert.equal(e.GITHUB_REF,'refs/heads/main');
for(const k of ['PAID_8591_ENABLED','PAID_FB_COLLECTION_ENABLED','FREE_8591_COLLECTION_ENABLED','FREE_8591_PUBLISH_ENABLED','FREE_GIFTS_ENABLED'])assert.equal(e[k],'false',k);
assert.equal(e.FB_APPROVED_PACKAGE_SHA,p.facebookRelease);assert.deepEqual(JSON.parse(e.FB_COLLECTION_LIMITS),{version:1,maxPostsPerRun:20,monthlyReservedRecords:5000});assert.equal(sha(Buffer.from(e.FB_OBSERVATION_TRIAL)),p.facebookTrialHash);
assert.equal(sha(await fs.readFile('hourly-package.zip')),p.after);
const regression=await fs.readFile('regression/half-hour-tests.log'),shadowBytes=await fs.readFile('shadow/half-hour-shadow-proof.json'),shadow=JSON.parse(shadowBytes);
assert.equal(sha(regression),p.regressionHash);assert.equal(sha(shadowBytes),p.shadowHash);
const tests=Number(regression.toString().match(/^# tests (\d+)$/m)?.[1]);assert(tests>=881&&tests===Number(regression.toString().match(/^# pass (\d+)$/m)?.[1])&&/^# fail 0$/m.test(regression.toString()));
assert.equal(shadow.status,'half_hour_shadow_verified');assert.equal(shadow.candidate,p.after);
assert(shadow.rounds.length===2&&shadow.rounds.every(round=>round.elapsedMs<25*60000&&round.queueClosed==='collection_finalized'));
assert.equal(Date.parse(shadow.rounds[1].scheduledFor)-Date.parse(shadow.rounds[0].scheduledFor),30*60000);
assert.equal(shadow.uniqueCards,shadow.rounds.reduce((n,round)=>n+round.cards,0));assert(shadow.uniqueCards>=4);
for(const k of ['paidCalls','realDiscordCalls','productionWrites'])assert.equal(shadow[k],0);
const recognitionBytes=await fs.readFile('recognition/half-hour-recognition-proof.json'),recognition=JSON.parse(recognitionBytes);
assert.equal(sha(recognitionBytes),p.recognitionHash);assert.equal(recognition.status,'bounded_real_recognition_verified');assert.equal(recognition.candidate,p.after);
assert.equal(recognition.configDocumentHash,shadow.configDocumentHash);
assert(recognition.batch.assigned>=4&&recognition.batch.checkpointed.length===recognition.batch.assigned&&!recognition.batch.deferred.length&&recognition.batch.peakHosts>=2);
assert(recognition.elapsedMs<25*60000);
for(const k of ['sourceDetailRequests','paidRequests','aiCalls','discordCalls','productionWrites'])assert.equal(recognition[k],0);
async function github(url){const r=await fetch('https://api.github.com/repos/'+e.GITHUB_REPOSITORY+url,{headers:{Authorization:'Bearer '+e.GITHUB_TOKEN,'User-Agent':'market-pilot-guarded-promotion'},signal:AbortSignal.timeout(15000),redirect:'error'});assert(r.ok,'github_read_failed');return r.json();}
for(const [id,head,workflow] of [[p.regressionRun,p.regressionHead,'qualify-pool-integration.yml'],[p.shadowRun,p.shadowHead,'probe-coordinator-checkpoints.yml'],[p.recognitionRun,p.recognitionHead,'half-hour-verify.yml']]){
  const q=await github('/actions/runs/'+id);assert.equal(q.status,'completed');assert.equal(q.conclusion,'success');assert.equal(q.run_attempt,1);assert.equal(q.head_sha,head);assert.equal(q.path,'.github/workflows/'+workflow);assert.equal(q.head_branch,'test/dec24-half-hour');
  const qualified=JSON.parse(Buffer.from((await github('/contents/half-hour-plan.json?ref='+head)).content,'base64'));assert.equal(qualified.after,p.after);
}
assert.equal((await github('/actions/workflows/hourly-push.yml')).state,'disabled_manually');
for(const w of ['hourly-push.yml','facebook-resume.yml','free-analysis-canary.yml','remote-recognition-pool.yml','remote-list-pool.yml','remote-detail-pool.yml','remote-publication-pool.yml'])assert((await github('/actions/workflows/'+w+'/runs?per_page=100')).workflow_runs.every(r=>r.status==='completed'),'formal_work_active');
const client=new S3Client({endpoint:e.R2_ENDPOINT,region:'auto',forcePathStyle:true,maxAttempts:1,credentials:{accessKeyId:e.R2_ACCESS_KEY_ID,secretAccessKey:e.R2_SECRET_ACCESS_KEY}});
const prefix='i015-trial/hourly-live-v1/',bucket='market-pilot-state-trial';
async function get(key,max=32*1024*1024){const o=await client.send(new GetObjectCommand({Bucket:bucket,Key:prefix+key}));assert(o.ContentLength<=max);return Buffer.from(await o.Body.transformToByteArray());}
try{
  const control=JSON.parse(await get('console-monitor-v1/current.json',8192));assert.equal(control.paused,false);assert.equal(control.projects['aov-8591'],true);assert.equal(control.projects['facebook-feed'],true);
  const raw=await get('facebook-feed-v1/state.json');let fb=JSON.parse(raw);
  if(fb.format==='fb-delta-v1'){
    await downloadBundle({...e,APPROVED_PACKAGE_SHA:'bf9ff02d6ed3603726dacf32674bccfe467d2eb643509ba16b8e9a660f90a35d'},{output:'fb-verified-decoder.mjs'});
    const {decodeCheckpoint}=await import('./fb-verified-decoder.mjs');fb=await decodeCheckpoint(raw,key=>get(key));
  }
  assert.equal(fb.version,1);assert(!fb.lease,'facebook_lease_active');
  const transport=new R2Transport({endpoint:e.R2_ENDPOINT,bucket,prefix:'i015-trial/hourly-live-v1',accessKeyId:e.R2_ACCESS_KEY_ID,secretAccessKey:e.R2_SECRET_ACCESS_KEY},{maxRequests:2400,maxUploadBytes:160*1024*1024});
  try{
    const store=new ObjectSnapshotStore(transport,{compressSnapshots:true,cacheSnapshots:true,reuseOwnedSegments:true,serializeCommits:true,maxBlobCacheBytes:32*1024*1024}),state=await store.read(),o=state.data.metadata.hourly,ct={get:(k,m)=>transport.getConfig(k,m),putIf:(k,b,c)=>transport.putConfig(k,b,c)},config=await readVersion(ct);
    assert(!state.data.metadata.gifts?.lease);assert.equal(config.version.documentHash,shadow.configDocumentHash);const {referenceCount,...bank}=recognition.bank;assert.deepEqual(config.version.documents.library.catalog.featureBank,bank);
    const before=rollback?p.after:p.before,after=rollback?p.before:p.after,steps=promotionSteps({before,after,publisher:o.publisherReleaseHash,configuration:config.version.releaseHash,lease:o.lease,collectionLease:o.collectionLease,enabled:o.enabled});
    if(steps.rebindConfiguration)await rebindRelease(ct,{expectedOldRelease:before,newRelease:after,expectedHeadHash:config.head.hash});
    const checked=await readVersion(ct,{expectedReleaseHash:after});assert.equal(checked.version.documentHash,config.version.documentHash);
    if(steps.rebindPublisher)await store.transact(data=>{assert.equal(digest(data),digest(state.data));assert(!data.metadata.gifts?.lease);assert(!data.metadata.hourly.lease&&!data.metadata.hourly.collectionLease);data.metadata.hourly.publisherReleaseHash=after;},{expectedRevision:state.revision});
    const verified=await store.read(),expected=structuredClone(state.data);expected.metadata.hourly.publisherReleaseHash=after;assert.equal(digest(verified.data),digest(expected));
    assert.equal(sha(await get('facebook-feed-v1/state.json')),sha(raw),'facebook_state_changed');
    console.log(JSON.stringify({status:'half_hour_bindings_verified',release:after,configurationRevision:checked.version.revision,documentHash:checked.version.documentHash,businessDataPreserved:true,facebookStatePreserved:true,pinSwitchRequired:true}));
  }finally{transport.close();}
}finally{client.destroy();}
