import fs from'node:fs/promises';import assert from'node:assert/strict';
import{R2Transport}from'./app/cloud-state/r2-transport.mjs';import{ObjectSnapshotStore}from'./app/cloud-state/object-store.mjs';import{digest}from'./app/cloud-state/storage.mjs';import{operational}from'./app/hourly/policy.mjs';
import{registerRemoteRecognitionBatch,adoptRemoteRecognitionBatch,recordRemoteRecognitionProgressBatch}from'./app/hourly/remote-recognition-coordinator.mjs';import{readRecognitionCheckpoint,validateCheckpointImages}from'./app/hourly/recognition-checkpoint.mjs';
import{executeRemoteRecognition}from'./app/hourly/remote-recognition-worker.mjs';
const e=process.env;assert.equal(e.GITHUB_REPOSITORY,'smallight0623-design/market-pilot-hourly-runner');assert(/^\d+$/.test(e.GITHUB_RUN_ID??''));assert.equal(e.APPROVED_PACKAGE_SHA,'6867febc35a55ba586226cee3bb845b92354b76fe0ab7904185aeaa9a92c98e8');
const prefix='i015-trial/coordinator-probe-'+e.GITHUB_RUN_ID;assert(/^i015-trial\/coordinator-probe-\d+$/.test(prefix));
const make=()=>{const transport=new R2Transport({endpoint:e.R2_ENDPOINT,bucket:'market-pilot-state-trial',prefix,accessKeyId:e.R2_ACCESS_KEY_ID,secretAccessKey:e.R2_SECRET_ACCESS_KEY},{maxRequests:500,maxUploadBytes:80*1024*1024});return{transport,store:new ObjectSnapshotStore(transport,{compressSnapshots:true,cacheSnapshots:true,reuseOwnedSegments:true,serializeCommits:true})};};
const first=make(),store=first.store,clients=[first.transport.client],now=Date.now(),reference=JSON.parse(await fs.readFile('reference/worker-bridge-serial.json')),assets=await fs.readFile('app/recognition/learned-assets.json'),proposals=[];
const context={release:e.APPROVED_PACKAGE_SHA,config:{revision:180,replayOnly:true},library:reference.bank.fingerprint},options={runId:'coordinator-'+e.GITHUB_RUN_ID,context,executionRelease:context.release,bank:reference.rows[0].result.skinBankIdentity,fixedAssets:{manifestHash:digest(assets),supplementHash:JSON.parse(assets).files['sift-supplement.json'].sha256},executionPolicy:reference.executionPatch.policy,batchId:'state-probe',owner:'saved-evidence-replay',clock:Date.now,admitNewWork:async()=>true};
let status='failed',failure=null,summary=null;
try{
 await store.initialize();
 for(const [index,row]of reference.rows.slice(0,2).entries()){
  assert.equal(row.result.referenceAssetManifestHash,digest(assets));const originals=[];
  for(const [n,name]of row.fixtures.entries()){const bytes=await fs.readFile('app/recognition/fixtures/'+name);assert.equal(digest(bytes),row.sourceHashes[n]);originals.push({bytes});}
  const urls=row.fixtures.map((_,n)=>'https://uploadcdn.8591.com.tw/state-probe-'+index+'-'+n+'.webp'),entry={row:{id:String(9910000000+index),contentHash:digest('coordinator replay source '+index),askingPrice:1000},capture:{observedAt:new Date(now).toISOString(),images:urls.map(url=>({url}))},publishedAt:new Date(now).toISOString(),needsAnalysis:true},hydrated={images:urls.map((url,n)=>({url,sha256:row.sourceHashes[n]})),totalBytes:originals.reduce((n,i)=>n+i.bytes.length,0)};proposals.push({entry,hydrated,originals,report:row.result});
 }
 await store.transact(state=>{const op=operational(state);op.publisherReleaseHash=context.release;op.lease={runId:options.runId,workRole:'analyze',expiresAt:new Date(now+25*60000).toISOString()};for(const p of proposals)op.candidates[p.entry.row.id]={id:p.entry.row.id,status:'ready',prepared:structuredClone(p.entry)};});
 const results=plan=>plan.assigned.map(a=>{const p=proposals.find(p=>p.entry.row.id===a.id);return{...p,task:a.task,claim:a.claim,envelope:{version:1,taskId:a.task.taskId,assignmentId:a.claim.assignmentId,executionRelease:options.executionRelease,executionPolicy:options.executionPolicy,report:p.report}};});
 const old=results(await registerRemoteRecognitionBatch(store,proposals,options)),current=results(await registerRemoteRecognitionBatch(store,proposals,options));assert(current[0].claim.generation>old[1].claim.generation);
 const stale=await adoptRemoteRecognitionBatch(store,old,options);assert.equal(stale.checkpointed.length,0);assert(stale.skipped.every(r=>r.reason==='stale_assignment'));
 const before=(await store.read()).revision,adopted=await adoptRemoteRecognitionBatch(store,current,options),after=(await store.read()).revision;assert.equal(adopted.checkpointed.length,2);assert.equal(after,before+1,'batch_not_one_commit');
 const repeated=await adoptRemoteRecognitionBatch(store,current,options);assert.equal(repeated.checkpointed.length,0);
 const fresh=make();clients.push(fresh.transport.client);const snapshot=await fresh.store.read(),op=operational(snapshot.data);for(const p of proposals){const c=op.candidates[p.entry.row.id];assert.equal(c.status,'ready');assert.equal(c.prepared.needsAnalysis,true);const checkpoint=await readRecognitionCheckpoint(fresh.store,c.prepared,context);validateCheckpointImages(checkpoint,p.originals);assert.deepEqual(checkpoint.adopted,p.report);}assert.equal(Object.keys(op.outbox).length,0);
 const next=results(await registerRemoteRecognitionBatch(store,proposals,options));assert(next[0].claim.generation>current[1].claim.generation);assert.notEqual(next[0].claim.assignmentId,current[0].claim.assignmentId);
 await store.transact(state=>{operational(state).candidates[proposals[0].entry.row.id].prepared.row.askingPrice++;});
 const changed=await adoptRemoteRecognitionBatch(store,next,options);assert.equal(changed.checkpointed.length,1);assert.equal(changed.skipped[0].reason,'source_changed');
 // Synthetic interruption of qualified evidence exercises durable progress,
 // not a new model-quality experiment. A replacement worker must receive the
 // original partial report and may not admit it as a completed checkpoint.
 const p=proposals[1],progressPlan=await registerRemoteRecognitionBatch(store,[p],options),partial=results(progressPlan)[0];
 partial.envelope.report=structuredClone(partial.envelope.report);partial.envelope.report.complete=false;
 const image=partial.envelope.report.images[0];image.status='partial';image.skins.primaryStatus='completed';image.skins.fixedReview={retryable:true,coverageComplete:false,sourceSha256:image.sourceSha256,reviewedCandidates:[],pendingCandidates:[]};
 const saved=await recordRemoteRecognitionProgressBatch(store,[partial],options);assert.deepEqual(saved.recorded,[p.entry.row.id]);
 const resumedPlan=await registerRemoteRecognitionBatch(store,[p],options),a=resumedPlan.assigned[0];assert(a.resumeReference);assert.notEqual(a.claim.assignmentId,partial.claim.assignmentId);
 for(const o of p.originals)await store.putBlob(o.bytes);
 const reader=make();clients.push(reader.transport.client);let resumeCalls=0;
 const resumed=await executeRemoteRecognition(a,{executionRelease:options.executionRelease,executionPolicy:options.executionPolicy,readBlob:h=>reader.store.getBlob(h),putBlob:b=>reader.store.putBlob(b),recognize:async(images,args)=>{resumeCalls++;assert.deepEqual(args.resumeReport,partial.envelope.report);assert.equal(args.maxSeconds,900);return p.report;}});
 assert.equal(resumeCalls,1);assert.equal(resumed.status,'completed');
 const envelope=JSON.parse(await store.getBlob(resumed.result.hash,{fresh:true}));
 const resumedAdmission=await adoptRemoteRecognitionBatch(store,[{...p,...a,envelope}],options);assert.deepEqual(resumedAdmission.checkpointed,[p.entry.row.id]);
 const restored=await readRecognitionCheckpoint(reader.store,(await reader.store.read()).data.metadata.hourly.candidates[p.entry.row.id].prepared,context);validateCheckpointImages(restored,p.originals);assert.deepEqual(restored.adopted,p.report);
 summary={staleClaimsRejected:2,checkpointedInOneCommit:2,repeatedAdmissions:0,freshStoreVerified:2,generationAfterCleanupMonotonic:true,changedSourceSkipped:true,otherSourceStillCheckpointed:true,outboxEmpty:true,sourceEvidenceRun:'51237588084',modelEvidenceReplayed:true,notNewPackageModelQualification:true,partialProgressSaved:true,replacementWorkerLoadedOriginalProgress:true,completedAfterResume:true,simulatedModelCalls:resumeCalls};status='completed';
}catch(error){failure=String(error.message).slice(0,300);process.exitCode=1;}
finally{for(const c of clients)c.destroy();const report={status,failure,prefix,summary,usage:first.transport.usage,productionWrites:0,sourceCalls:0,modelCalls:0,paidRequests:0,discordCalls:0,limitations:['Isolated R2 state with synthetic source records and previously qualified model outputs; no live source, valuation, notifications or publishing.','Caller integration, real execution package qualification and guarded promotion remain required.']};await fs.writeFile('probe-private/coordinator-checkpoint-proof.json',JSON.stringify(report,null,2));console.log(JSON.stringify(report));}
