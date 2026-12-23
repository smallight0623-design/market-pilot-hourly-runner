import fs from 'node:fs/promises';import assert from 'node:assert/strict';import os from 'node:os';
import{digest}from'./app/cloud-state/storage.mjs';import{runAdoptedRecognition}from'./app/recognition/runtime.mjs';
import{createRemoteRecognitionTask,assignRemoteRecognition,acceptRemoteRecognition}from'./app/hourly/remote-recognition-contract.mjs';import{executeRemoteRecognition,runRemoteRecognitionPair}from'./app/hourly/remote-recognition-worker.mjs';
import{assertEquivalentRecognition}from'./recognition-result-comparison.mjs';import{trackOwnedMemory}from'./probe-owned-memory.mjs';
const mode=process.argv[2];assert(['serial','left','right'].includes(mode));
for(const k of ['R2_ACCESS_KEY_ID','R2_SECRET_ACCESS_KEY','OPENAI_API_KEY','SCRAPPEY_API_KEY','DISCORD_TOKEN'])assert(!process.env[k],'probe_credentials_present');
const referenceBytes=await fs.readFile('reference/recognition-serial.json');assert.equal(digest(referenceBytes),process.env.REFERENCE_SHA);const reference=JSON.parse(referenceBytes),patch=JSON.parse(await fs.readFile('probe-private/auxiliary-patch.json')),workerPatch=JSON.parse(await fs.readFile('probe-private/remote-worker-patch.json'));
assert.equal(reference.executionPolicy,'complete-selected-auxiliary-v1');assert.deepEqual(patch,reference.executionPatch);
const executionRelease=digest({base:'8fdd11d84114218039ca4b579503db12f71e76f31460911fa748da48deab94fc',patch,workerPatch}),assets=await fs.readFile('app/recognition/learned-assets.json'),fixedAssets={manifestHash:digest(assets),supplementHash:JSON.parse(assets).files['sift-supplement.json'].sha256};
const startedAt=new Date().toISOString(),start=performance.now(),rows=[],blobs=new Map(),entries=new Map(),calls={recognition:0,blobReads:0,blobPuts:0},memory=trackOwnedMemory({limitBytes:Math.min(8*1024**3,Math.floor(os.totalmem()/2)),rssLimitBytes:Math.min(8*1024**3,Math.floor(os.totalmem()/2))});let status='completed',failure=null,reuseVerified=false,oldClaimRejected=false;
try{
 const selected=reference.rows.map((r,n)=>({...r,n})).filter(r=>mode==='serial'||r.n%2===(mode==='left'?0:1)),assignments=[];
 for(const r of selected){
  const bytes=await fs.readFile('app/recognition/fixtures/'+r.fixture);assert.equal(digest(bytes),r.sha256);blobs.set(r.sha256,bytes);
  const now=Date.now(),url='https://uploadcdn.8591.com.tw/offline-probe-'+r.n+'.webp',entry={row:{id:String(9900000000+r.n),contentHash:digest('offline-source-'+r.n)},capture:{observedAt:new Date(now).toISOString(),images:[{url}]},publishedAt:new Date(now).toISOString()},context={release:'8fdd11d84114218039ca4b579503db12f71e76f31460911fa748da48deab94fc',library:reference.bank.fingerprint,config:{offlineProbe:true}},hydrated={images:[{url,sha256:r.sha256}],totalBytes:bytes.length},options={executionRelease,executionPolicy:patch.policy,bank:r.result.skinBankIdentity,fixedAssets,now};
  const task=createRemoteRecognitionTask(entry,context,hydrated,options),claim=assignRemoteRecognition(task,{batchId:'bridge-'+mode,owner:'worker-'+mode,generation:1,expiresAt:new Date(now+25*60000).toISOString(),now});
  entries.set(task.taskId,{r,entry,context,hydrated,options,originals:[{bytes}]});assignments.push({task,claim});
 }
 const io={executionRelease,executionPolicy:patch.policy,python:process.env.RECOGNITION_PYTHON,async readBlob(h,max){calls.blobReads++;assert(blobs.has(h));const b=blobs.get(h);assert(b.length<=max);return b;},async putBlob(b){calls.blobPuts++;const h=digest(b);if(blobs.has(h))assert.deepEqual(blobs.get(h),b);else blobs.set(h,b);return{hash:h,bytes:b.length};},async recognize(images,options){calls.recognition++;return runAdoptedRecognition(images,options);}};
 for(let i=0;i<assignments.length;i+=2){
  const pair=assignments.slice(i,i+2),outcomes=await runRemoteRecognitionPair(pair,io);
  for(const [j,outcome]of outcomes.entries()){
   assert.equal(outcome.status,'fulfilled',outcome.reason?.message);const result=outcome.value,a=pair[j],data=entries.get(a.task.taskId),envelope=JSON.parse(blobs.get(result.result.hash));assert.equal(result.status,'completed');
   const admitted=acceptRemoteRecognition(a.task,a.claim,envelope,{...data,...data.options,now:Date.now()}),diagnostics=assertEquivalentRecognition(admitted.report,data.r.result);
   rows.push({fixture:data.r.fixture,sha256:data.r.sha256,result:admitted.report,taskId:a.task.taskId,diagnostics});
  }
 }
 const first=assignments[0],data=entries.get(first.task.taskId),oldEnvelope=[...blobs.values()].map(b=>{try{return JSON.parse(b);}catch{return null;}}).find(e=>e?.taskId===first.task.taskId),oldBytes=Buffer.from(JSON.stringify(oldEnvelope)),resumeReference={hash:digest(oldBytes),bytes:oldBytes.length};assert(blobs.has(resumeReference.hash));
 const now=Date.now(),nextClaim=assignRemoteRecognition(first.task,{batchId:'bridge-'+mode,owner:'restart-'+mode,generation:2,expiresAt:new Date(now+5*60000).toISOString(),now}),before=calls.recognition,reused=await executeRemoteRecognition({task:first.task,claim:nextClaim,resumeReference},io);
 assert.equal(calls.recognition,before);acceptRemoteRecognition(first.task,nextClaim,JSON.parse(blobs.get(reused.result.hash)),{...data,...data.options,now});reuseVerified=true;
 assert.throws(()=>acceptRemoteRecognition(first.task,nextClaim,oldEnvelope,{...data,...data.options,now}),/remote_result_fenced/);oldClaimRejected=true;memory.assertHealthy();
}catch(e){status='failed';failure=String(e.message).slice(0,500);process.exitCode=1;}
finally{
 const usage=await memory.stop();if(usage.exceeded||usage.error){status='failed';failure='memory_guard_failed';process.exitCode=1;}
 const report={mode,status,failure,workersPerMachine:2,startedAt,finishedAt:new Date().toISOString(),elapsedMs:performance.now()-start,executionRelease,executionReleaseType:'scratch_receipt_fingerprint_not_deployable_release',referenceSha:digest(referenceBytes),bank:reference.bank,executionPatch:patch,workerPatch,memory:usage,hardware:{cpu:os.cpus()[0]?.model,logicalCpus:os.cpus().length,totalMemoryBytes:os.totalmem()},reuseVerified,oldClaimRejected,calls,rows,synthetic:true,sourceCalls:0,paidRequests:0,aiCalls:0,discordCalls:0,productionWrites:0};
 await fs.writeFile('probe-private/worker-bridge-'+mode+'.json',JSON.stringify(report));console.log(JSON.stringify({mode,status,failure,completed:rows.length,elapsedMs:report.elapsedMs,reuseVerified,oldClaimRejected,memory:usage,calls}));
}
