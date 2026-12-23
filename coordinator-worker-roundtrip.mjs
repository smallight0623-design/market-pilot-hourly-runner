import fs from 'node:fs/promises';import assert from 'node:assert/strict';
import {R2Transport} from './app/cloud-state/r2-transport.mjs';import {ObjectSnapshotStore} from './app/cloud-state/object-store.mjs';import {digest} from './app/cloud-state/storage.mjs';
import {operational} from './app/hourly/policy.mjs';import {registerRemoteRecognitionBatch,adoptRemoteRecognitionBatch} from './app/hourly/remote-recognition-coordinator.mjs';import {readRecognitionCheckpoint,validateCheckpointImages} from './app/hourly/recognition-checkpoint.mjs';import {compareReferenceImages} from './reference-image-comparison.mjs';
const e=process.env,mode=process.argv[2];assert(['prepare','adopt'].includes(mode));assert.equal(e.GITHUB_REPOSITORY,'smallight0623-design/market-pilot-hourly-runner');assert(/^\d+$/.test(e.GITHUB_RUN_ID));
const execution=JSON.parse(await fs.readFile('remote-execution-plan.json')),referenceBytes=await fs.readFile('reference/recognition-serial.json');assert.equal(digest(referenceBytes),'fa78d449c24ad3d0d9e863dfc7c451636f20ada7fe76c7e92448d004142ad985');const reference=JSON.parse(referenceBytes);
assert.equal(digest(await fs.readFile('hourly-package.zip')),execution.after);
const prefix='i015-trial/coordinator-workers-'+e.GITHUB_RUN_ID,runId='coordinator-workers-'+e.GITHUB_RUN_ID,transport=new R2Transport({endpoint:e.R2_ENDPOINT,bucket:'market-pilot-state-trial',prefix,accessKeyId:e.R2_ACCESS_KEY_ID,secretAccessKey:e.R2_SECRET_ACCESS_KEY},{maxRequests:1600,maxUploadBytes:160*1024*1024}),store=new ObjectSnapshotStore(transport,{compressSnapshots:true,cacheSnapshots:true,reuseOwnedSegments:true,serializeCommits:true,reuseBlobs:true,maxBlobCacheBytes:32*1024*1024});
let proof={status:'failed',mode,prefix,sourceCalls:0,paidRequests:0,aiCalls:0,discordCalls:0,productionWrites:0,formalIntegrationImplemented:false,synthetic:true};
try{
 if(mode==='prepare'){
  const hosts=Number(e.ROUNDTRIP_HOSTS);assert([2,5,10,20].includes(hosts));await store.initialize();
  const now=Date.now(),assets=await fs.readFile('app/recognition/learned-assets.json'),policy=JSON.parse(await fs.readFile('app/hourly/remote-execution-policy.json'));
  assert.deepEqual(policy,reference.executionPatch);
  const context={release:execution.after,config:{revision:180,syntheticRoundtrip:true},library:reference.bank.fingerprint};
  const options={runId,context,executionRelease:execution.after,executionPolicy:policy.policy,bank:reference.rows[0].result.skinBankIdentity,fixedAssets:{manifestHash:digest(assets),supplementHash:JSON.parse(assets).files['sift-supplement.json'].sha256},batchId:'dispatch-'+e.GITHUB_RUN_ID,owner:'isolated-pool-'+e.GITHUB_RUN_ID};
  const proposals=[];
  for(let n=0;n<hosts*2;n++){
   const rows=[reference.rows[n%4],reference.rows[(n+1)%4]],images=[];let totalBytes=0;
   for(const [index,row]of rows.entries()){const bytes=await fs.readFile('app/recognition/fixtures/'+row.fixture);assert.equal(digest(bytes),row.sha256);const ref=await store.putBlob(bytes);assert.equal(ref.hash,row.sha256);images.push({url:'https://uploadcdn.8591.com.tw/isolated-roundtrip-'+n+'-'+index+'.webp',sha256:ref.hash});totalBytes+=bytes.length;}
   const entry={row:{id:String(9920000000+n),contentHash:digest('synthetic roundtrip '+n),askingPrice:1000},capture:{observedAt:new Date(now).toISOString(),images:images.map(i=>({url:i.url}))},publishedAt:new Date(now).toISOString(),needsAnalysis:true};proposals.push({entry,hydrated:{images,totalBytes},fixtures:rows.map(r=>r.fixture)});
  }
  await store.transact(state=>{const op=operational(state);op.publisherReleaseHash=context.release;op.lease={runId,workRole:'analyze',expiresAt:new Date(now+30*60000).toISOString()};for(const p of proposals)op.candidates[p.entry.row.id]={id:p.entry.row.id,status:'ready',prepared:p.entry};});
  const assigned=await registerRemoteRecognitionBatch(store,proposals,{...options,clock:Date.now,admitNewWork:async()=>true});assert.equal(assigned.assigned.length,hosts*2);assert.deepEqual(assigned.skipped,[]);
  const snapshot=await store.read();const plan={version:1,githubRunId:e.GITHUB_RUN_ID,hosts,prefix,options,preparedAt:new Date().toISOString(),readyRevision:snapshot.revision,proposals,assignments:assigned.assigned};
  await fs.mkdir('roundtrip-plan',{recursive:true});await fs.writeFile('roundtrip-plan/plan.json',JSON.stringify(plan));
  await fs.appendFile(e.GITHUB_OUTPUT,'matrix='+JSON.stringify({host:Array.from({length:hosts},(_,i)=>i)})+'\n');proof={...proof,status:'coordinator_registered_assignments',hosts,assignments:assigned.assigned.length,readyRevision:snapshot.revision,executionRelease:execution.after};
 }else{
  const plan=JSON.parse(await fs.readFile('roundtrip-plan/plan.json'));assert.equal(plan.prefix,prefix);assert.equal(plan.githubRunId,e.GITHUB_RUN_ID);assert.equal(plan.options.executionRelease,execution.after);
  const assets=await fs.readFile('app/recognition/learned-assets.json');assert.deepEqual(plan.options.fixedAssets,{manifestHash:digest(assets),supplementHash:JSON.parse(assets).files['sift-supplement.json'].sha256});assert.deepEqual(plan.options.bank,reference.rows[0].result.skinBankIdentity);
  const before=await store.read();assert.equal(before.revision,plan.readyRevision,'worker_changed_coordinator_state');const results=[],timings=[],memory=[],diagnostics=[];
  for(let host=0;host<plan.hosts;host++){
   const worker=JSON.parse(await fs.readFile('results/assigned-worker-'+host+'.json')),broker=JSON.parse(await fs.readFile('results/assigned-broker-'+host+'.json'));
   assert.equal(worker.status,'completed');assert.equal(worker.host,host);assert.equal(worker.executionRelease,execution.after);assert.equal(worker.results.length,2);assert.equal(broker.status,'completed');assert.equal(broker.mutableRootWrites,0);assert.equal(broker.workerCredentialsPassed,false);
   for(const m of [worker.memory,broker.memory])assert(!m.exceeded&&!m.error);memory.push({host,worker:worker.memory,broker:broker.memory});
   timings.push({at:Date.parse(worker.startedAt),delta:1},{at:Date.parse(worker.finishedAt),delta:-1});
   const expected=plan.assignments.slice(host*2,host*2+2);for(const [n,r]of worker.results.entries()){
    const a=expected[n];assert.equal(r.taskId,a.task.taskId);assert.equal(r.assignmentId,a.claim.assignmentId);assert.equal(r.status,'completed');assert(/^[a-f0-9]{64}$/.test(r.result.hash)&&r.result.bytes<=5*1024*1024);
    const bytes=await store.getBlob(r.result.hash,{fresh:true});assert.equal(bytes.length,r.result.bytes);assert.equal(digest(bytes),r.result.hash);const envelope=JSON.parse(bytes),p=plan.proposals.find(p=>p.entry.row.id===a.id),originals=[];
    for(const image of p.hydrated.images){const bytes=await store.getBlob(image.sha256);assert.equal(digest(bytes),image.sha256);originals.push({bytes});}
    diagnostics.push(compareReferenceImages(envelope.report,p.fixtures,p.hydrated.images.map(i=>i.sha256),reference));results.push({...p,...a,envelope,originals});
   }
  }
  assert.equal(new Set(results.map(r=>r.task.taskId)).size,plan.hosts*2);
  const admitted=await adoptRemoteRecognitionBatch(store,results,{...plan.options,clock:Date.now});assert.equal(admitted.checkpointed.length,results.length);assert.deepEqual(admitted.skipped,[]);
  const after=await store.read();assert.equal(after.revision,before.revision+1,'not_one_batch_commit');
  const freshTransport=new R2Transport({endpoint:e.R2_ENDPOINT,bucket:'market-pilot-state-trial',prefix,accessKeyId:e.R2_ACCESS_KEY_ID,secretAccessKey:e.R2_SECRET_ACCESS_KEY},{maxRequests:300,maxUploadBytes:1});
  try{const fresh=new ObjectSnapshotStore(freshTransport),saved=await fresh.read(),op=operational(saved.data);assert.deepEqual(op.outbox,{});assert.deepEqual(op.records,{});assert.equal(Object.keys(op.remoteRecognitionAssignments).length,0);
   for(const r of results){const c=op.candidates[r.entry.row.id];assert.equal(c.status,'ready');assert.equal(c.prepared.needsAnalysis,true);const checkpoint=await readRecognitionCheckpoint(fresh,c.prepared,plan.options.context);validateCheckpointImages(checkpoint,r.originals,{expectedSkinBank:plan.options.bank,expectedFixedAssets:plan.options.fixedAssets});assert.deepEqual(checkpoint.adopted,r.envelope.report);}
  }finally{freshTransport.close();}
  const replay=await adoptRemoteRecognitionBatch(store,results,{...plan.options,clock:Date.now});assert.equal(replay.checkpointed.length,0);
  let active=0,peakHosts=0;for(const t of timings.sort((a,b)=>a.at-b.at||a.delta-b.delta)){assert(Number.isFinite(t.at));active+=t.delta;peakHosts=Math.max(peakHosts,active);}assert.equal(active,0);
  proof={...proof,status:'registered_worker_coordinator_roundtrip_verified',hosts:plan.hosts,peakHosts,completedTasks:results.length,images:results.reduce((n,r)=>n+r.originals.length,0),readyToCheckpointMs:Date.now()-Date.parse(plan.preparedAt),executionRelease:execution.after,workerRootUnchanged:true,oneAdmissionCommit:true,freshCheckpoints:results.length,replayAdmitted:0,memory,diagnostics};
 }
}catch(error){proof.failure=String(error.message).slice(0,220);process.exitCode=1;}
finally{transport.close();await fs.mkdir('roundtrip-proof',{recursive:true});await fs.writeFile('roundtrip-proof/'+mode+'.json',JSON.stringify(proof,null,2));console.log(JSON.stringify({...proof,memory:undefined,diagnostics:undefined}));}
