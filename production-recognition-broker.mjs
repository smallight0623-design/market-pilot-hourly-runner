import path from 'node:path';
import {cpuAssetContext} from './app/recognition/catalog-evidence.mjs';
import fs from 'node:fs/promises';
import os from 'node:os';
import assert from 'node:assert/strict';
import {fork} from 'node:child_process';
import {R2Transport} from './app/cloud-state/r2-transport.mjs';
import {ObjectSnapshotStore} from './app/cloud-state/object-store.mjs';
import {digest} from './app/cloud-state/storage.mjs';
import * as recognitionPool from './app/hourly/remote-recognition-pool.mjs';
import {validateRemoteAssignment} from './app/hourly/remote-recognition-contract.mjs';
import {readVersion} from './app/configuration/versions.mjs';
import {installCatalogBank} from './app/catalog/runtime.mjs';
import {fixedAssetContext} from './app/recognition/fixed-proof.mjs';
import {controlGate} from './app/monitor-control.mjs';
import {createBlobCapability} from './worker-blob-capability.mjs';
import {trackOwnedMemory} from './probe-owned-memory.mjs';

const env=process.env,host=Number(env.REMOTE_HOST),planHash=env.REMOTE_PLAN_HASH;
const {readRemotePlan,remoteClaimsCurrent,remoteReceiptKey,recognitionWorkForHost}=recognitionPool;
assert.equal(env.GITHUB_REPOSITORY,'smallight0623-design/market-pilot-hourly-runner');
assert.equal(env.GITHUB_REF,'refs/heads/main');assert.equal(env.GITHUB_RUN_ATTEMPT,'1');
assert(Number.isInteger(host)&&host>=0&&host<20&&/^[a-f0-9]{64}$/.test(planHash));
assert.equal(digest(await fs.readFile('hourly-package.zip')),env.APPROVED_PACKAGE_SHA);
const transport=new R2Transport({endpoint:env.R2_ENDPOINT,bucket:'market-pilot-state-trial',prefix:'i015-trial/hourly-live-v1',accessKeyId:env.R2_ACCESS_KEY_ID,secretAccessKey:env.R2_SECRET_ACCESS_KEY},{maxRequests:300,maxUploadBytes:40*1024*1024});
const store=new ObjectSnapshotStore(transport),cap=createBlobCapability(store);
const receipt={version:1,planHash,host,release:env.APPROVED_PACKAGE_SHA,results:[]};
let memory;
try{
  const plan=await readRemotePlan(store,planHash);assert.equal(plan.release,env.APPROVED_PACKAGE_SHA);assert(host<plan.hosts);
  const assignments=recognitionWorkForHost?recognitionWorkForHost(plan,host):plan.assignments.slice(host*2,host*2+2);
  const policy=JSON.parse(await fs.readFile('app/hourly/remote-execution-policy.json'));
  assert.equal(plan.executionPolicy,policy.policy);assert.deepEqual(plan.fixedAssets,fixedAssetContext());
  for(const a of assignments){
    validateRemoteAssignment(a.task,a.claim,{executionRelease:plan.release});
    const raw=await store.getBlob(a.taskRef.hash,{fresh:true});assert.equal(raw.length,a.taskRef.bytes);assert.deepEqual(JSON.parse(raw),a.task);
    assert.deepEqual(a.task.bank,plan.bank);assert.deepEqual(a.task.fixedAssets,plan.fixedAssets);
  }
  const config=()=>readVersion({get:(key,max)=>transport.getConfig(key,max)},{expectedReleaseHash:plan.release});
  const monitor=controlGate({get:(key,max)=>transport.getControl(key,max)},'aov-8591');
  const current=async()=>await monitor()&&await remoteClaimsCurrent(transport,plan,assignments)&&(await config())?.head.hash===plan.configHash;
  assert(await current(),'remote_claim_not_current');
  const active=await config();assert.equal(active.head.hash,plan.configHash);
  const {referenceCount,...bankManifest}=plan.bank;
  assert.deepEqual(active.version.documents.library.catalog.featureBank,bankManifest);
  const installed=await installCatalogBank(active.version.documents.library,{get:(key,max)=>transport.getCatalog(key,max)});
  assert.equal(installed.referenceCount,referenceCount);
  assert(await current(),'remote_claim_not_current');
  // The model process sees only its own two immutable tasks and allowed blobs.
  const allowed=new Set(assignments.flatMap(a=>[
    ...(a.imageIndices??a.task.images.map((_,n)=>n+1)).map(n=>a.task.images[n-1].sha256),
    ...(a.resumeReference?[a.resumeReference.hash]:[])
  ])),saved=new Map();
  const cpuLock=cpuAssetContext();
  const cpuReviewAssets=cpuLock?path.resolve('app/recognition/cpu-review-assets'):null;
  if(cpuReviewAssets)assert.equal(digest(await fs.readFile(path.join(cpuReviewAssets,'cpu-lock.json'))),cpuLock);
  await fs.writeFile('worker-plan.json',JSON.stringify({release:plan.release,executionPolicy:plan.executionPolicy,recognitionEndsAt:plan.recognitionEndsAt,assignments,cpuReviewAssets}));
  const limit=Math.min(8*1024**3,Math.floor(os.totalmem()/2));memory=trackOwnedMemory({limitBytes:limit,rssLimitBytes:limit});
  const childEnv=Object.fromEntries(['PATH','HOME','LANG','SystemRoot','SYSTEMROOT','WINDIR','TEMP','TMP','RECOGNITION_PYTHON'].filter(k=>env[k]).map(k=>[k,env[k]]));
  const child=fork('./production-recognition-worker.mjs',[],{env:childEnv,stdio:['ignore','inherit','inherit','ipc']});
  child.on('message',async m=>{
    if(m?.type==='gate_request'){
      let allowed=false;try{allowed=await current();}catch{}if(child.connected)child.send({type:'gate_response',id:m.id,current:allowed},()=>{});return;
    }
    if(m?.type!=='blob_request')return;
    let response;try{
      if(m.op==='readBlob')assert(allowed.has(m.hash),'remote_blob_not_assigned');
      const value=await cap.handle(m);if(m.op==='putBlob')saved.set(value.hash,value.bytes);response={type:'blob_response',id:m.id,value};
    }catch{response={type:'blob_response',id:m.id,error:'assigned_blob_request_failed'};}
    if(child.connected)child.send(response,()=>{});
  });
  const exit=await new Promise((resolve,reject)=>{child.once('error',reject);child.once('exit',(code,signal)=>resolve({code,signal}));});
  assert.equal(exit.code,0,'remote_worker_failed');memory.assertHealthy();
  const report=JSON.parse(await fs.readFile('worker-results.json','utf8'));
  assert(report.results.length<=assignments.length);
  for(const r of report.results)assert.equal(saved.get(r.result.hash),r.result.bytes,'worker_result_not_written');
  Object.assign(receipt,report);
}catch(error){console.log(JSON.stringify({event:'remote_worker_failed',host,code:/^[a-z_]+$/.test(error.message)?error.message:'remote_worker_error'}));process.exitCode=1;}
finally{
  if(memory){const usage=await memory.stop();if(usage.exceeded||usage.error){receipt.results=[];process.exitCode=1;}receipt.memory=usage;}
  try{const key=remoteReceiptKey(planHash,host),bytes=Buffer.from(JSON.stringify(receipt));await transport.putIf(key,bytes,{absent:true});}
  catch(error){console.log(JSON.stringify({event:'remote_receipt_not_confirmed',host}));process.exitCode=1;}
  transport.close();console.log(JSON.stringify({event:'remote_worker_finished',host,results:receipt.results.length}));
}
