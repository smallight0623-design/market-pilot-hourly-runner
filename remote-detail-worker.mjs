import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {gunzipSync} from 'node:zlib';
import {R2Transport} from './app/cloud-state/r2-transport.mjs';
import {ObjectSnapshotStore} from './app/cloud-state/object-store.mjs';
import {digest} from './app/cloud-state/storage.mjs';
import {executeRemoteDetailTask,readRemoteDetailPlan} from './app/hourly/remote-detail-pool.mjs';
import {readScraplingDetail} from './app/scrapling/provider.mjs';
import {readVersion} from './app/configuration/versions.mjs';
import {controlGate} from './app/monitor-control.mjs';

const env=process.env,host=Number(env.REMOTE_HOST),planHash=env.REMOTE_PLAN_HASH;
assert.equal(env.GITHUB_REPOSITORY,'smallight0623-design/market-pilot-hourly-runner');
assert.equal(env.GITHUB_REF,'refs/heads/main');
assert.equal(env.GITHUB_RUN_ATTEMPT,'1');
assert(Number.isInteger(host)&&host>=0&&host<10&&/^[a-f0-9]{64}$/.test(planHash));
assert.equal(digest(await readFile('hourly-package.zip')),env.APPROVED_PACKAGE_SHA);
const transport=new R2Transport({endpoint:env.R2_ENDPOINT,bucket:'market-pilot-state-trial',prefix:'i015-trial/hourly-live-v1',accessKeyId:env.R2_ACCESS_KEY_ID,secretAccessKey:env.R2_SECRET_ACCESS_KEY},{maxRequests:500,maxUploadBytes:32*1024*1024});
const store=new ObjectSnapshotStore(transport,{reuseBlobs:true});
const monitor=controlGate({get:(key,max)=>transport.getControl(key,max)},'aov-8591');
try{
  const plan=await readRemoteDetailPlan(store,planHash),task=plan.tasks[host];
  assert(task&&plan.release===env.APPROVED_PACKAGE_SHA);
  const current=async p=>{
    if(Date.now()>=p.expiresAt||!await monitor()||
      (await readVersion({get:(key,max)=>transport.getConfig(key,max)},{expectedReleaseHash:p.release}))?.head.hash!==p.configHash)return false;
    // The free-detail ledger and collection lease are inline in the verified
    // root. Avoid fetching the entire segmented business snapshot per worker.
    const head=JSON.parse((await transport.get('HEAD.json',4096)).bytes);
    if(head.formatVersion!==1||!Number.isSafeInteger(head.revision)||!/^[a-f0-9]{64}$/.test(head.hash))return false;
    const stored=await transport.get(`revisions/${head.revision}-${head.hash}.json`,40*1024*1024);
    if(!stored||digest(stored.bytes)!==head.hash)return false;
    const raw=stored.bytes[0]===31?gunzipSync(stored.bytes,{maxOutputLength:40*1024*1024}):stored.bytes;
    const snapshot=JSON.parse(raw),op=snapshot.data.metadata.hourly,lease=op.collectionLease;
    if(snapshot.revision!==head.revision||snapshot.commitId!==head.commitId||op.publisherReleaseHash!==p.release||
      lease?.runId!==p.runId||lease.workRole!=='collect'||Date.parse(lease.expiresAt)<=Date.now())return false;
    const key=p.runId+':'+task.id+':0';
    const request=op.freeDetailRequests?.[key];
    return request?.runId===p.runId&&request.id===task.id&&request.status==='started';
  };
  const receipt=await executeRemoteDetailTask({store,planHash,host,current,read:url=>readScraplingDetail(url,{python:env.SCRAPLING_PYTHON})});
  console.log(JSON.stringify({event:'remote_detail_finished',host,startedAt:receipt.startedAt,finishedAt:receipt.finishedAt}));
}catch(error){
  console.log(JSON.stringify({event:'remote_detail_worker_failed',host,code:/^[a-z_]+$/.test(error.message)?error.message:'remote_detail_worker_error'}));
  process.exitCode=1;
}finally{transport.close();}
