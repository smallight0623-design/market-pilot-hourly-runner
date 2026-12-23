// Integration building block, currently unused by the production runner.
// Only the original coordinator may call these under its existing hourly lease.
import assert from 'node:assert/strict';
import {canonical,digest} from '../cloud-state/storage.mjs';
import {assertRun} from './policy.mjs';
import {createRemoteRecognitionTask,assignRemoteRecognition,acceptRemoteRecognition,recognitionSourceBinding,validateRemoteResultBinding} from './remote-recognition-contract.mjs';
import {validateRemoteWorkerReport} from './remote-recognition-worker.mjs';
const encode=v=>Buffer.from(JSON.stringify(canonical(v))),maxBytes=5*1024*1024;
function execution(op,context,executionRelease,runId){assert.equal(op.lease?.runId,runId,'remote_analysis_coordinator_required');assert.equal(op.lease?.workRole,'analyze','remote_analysis_coordinator_required');assert.equal(op.publisherReleaseHash,context.release,'remote_coordinator_release_changed');assert.equal(executionRelease,context.release,'remote_coordinator_package_mismatch');}
function eligible(op,id,entry,context,now){
 const c=op.candidates[id];
 if(c?.status!=='ready'||!c.prepared?.needsAnalysis)return 'candidate_not_ready';
 if(op.records[id]?.messageId||op.records[id]?.lifecycle?.deletedAt||op.records[id]?.display?.removedAt)return 'existing_or_removed_card';
 if(Object.values(op.outbox??{}).some(x=>x.id===id&&['started','unknown'].includes(x.status)))return 'unresolved_delivery_intent';
 if(recognitionSourceBinding(c.prepared,context)!==recognitionSourceBinding(entry,context))return 'source_changed';
 const observed=Date.parse(c.prepared.capture.observedAt);if(!Number.isFinite(observed)||observed>now||now-observed>86400000)return 'source_expired';
 return null;
}
export async function registerRemoteRecognitionBatch(store,proposals,{runId,context,executionRelease,bank,fixedAssets,executionPolicy,batchId,owner,clock=Date.now,admitNewWork}={}){
 assert(Array.isArray(proposals)&&proposals.length>0&&proposals.length<=40,'remote_batch_limit');assert.equal(new Set(proposals.map(p=>p.entry.row.id)).size,proposals.length,'remote_batch_duplicate');assert.equal(executionRelease,context.release,'remote_coordinator_package_mismatch');
 assert(typeof admitNewWork==='function'&&await admitNewWork()===true,'remote_new_work_not_admitted');
 const staged=[];
 for(const p of proposals){const task=createRemoteRecognitionTask(p.entry,context,p.hydrated,{executionRelease,bank,fixedAssets,executionPolicy,now:clock()}),bytes=encode(task),ref=await store.putBlob(bytes);assert.equal(ref.hash,digest(bytes));assert.equal(ref.bytes,bytes.length);staged.push({...p,task,taskRef:ref});}
 assert(await admitNewWork()===true,'remote_new_work_not_admitted');const now=clock();const receipt=await store.transact(state=>{
  const op=assertRun(state,runId,now);execution(op,context,executionRelease,runId);
  const old=op.remoteRecognitionAssignments??{},live=Object.fromEntries(Object.entries(old).filter(([id,a])=>Date.parse(a.claim.expiresAt)>now&&op.candidates[id]?.status==='ready'));
  const assigned=[],skipped=[];let generation=op.remoteRecognitionSequence??Math.max(0,...Object.values(old).map(a=>a.claim.generation));assert(Number.isSafeInteger(generation)&&generation>=0,'remote_generation_invalid');
  for(const p of staged){const id=p.entry.row.id,reason=eligible(op,id,p.entry,context,now);if(reason){skipped.push({id,reason});continue;}
   if(!live[id]&&Object.keys(live).length>=80){skipped.push({id,reason:'assignment_capacity'});continue;}
   generation++;assert(Number.isSafeInteger(generation),'remote_generation_overflow');const claim=assignRemoteRecognition(p.task,{batchId,owner,generation,expiresAt:new Date(now+25*60000).toISOString(),now});
   const previous=old[id],progress=previous?.taskId===p.task.taskId&&previous.contextHash===digest(context)?previous.progressRef:null;
   live[id]={taskId:p.task.taskId,sourceBinding:p.task.sourceBinding,contextHash:digest(context),taskRef:p.taskRef,claim,...(progress?{progressRef:progress}:{})};assigned.push({id,task:p.task,claim,taskRef:p.taskRef,...(progress?{resumeReference:progress}:{})});
  }
  op.remoteRecognitionAssignments=live;op.remoteRecognitionSequence=generation;return{assigned,skipped};
 });return receipt.result;
}
// Incomplete evidence is retained for a later worker, never as an ordinary
// analysis checkpoint. Only the original coordinator can attach this reference.
export async function recordRemoteRecognitionProgressBatch(store,results,{runId,context,executionRelease,bank,fixedAssets,executionPolicy,clock=Date.now}={}){
 assert(Array.isArray(results)&&results.length>0&&results.length<=40,'remote_batch_limit');assert.equal(new Set(results.map(r=>r.entry.row.id)).size,results.length,'remote_batch_duplicate');assert.equal(executionRelease,context.release,'remote_coordinator_package_mismatch');
 const staged=[];
 for(const r of results){
  validateRemoteResultBinding(r.task,r.claim,r.envelope,{entry:r.entry,context,hydrated:r.hydrated,executionRelease,bank,fixedAssets,executionPolicy,originals:r.originals,now:clock()});
  assert.equal(r.envelope.report?.complete,false,'remote_progress_not_partial');
  validateRemoteWorkerReport(r.envelope.report,r.task,r.originals);
  const bytes=encode(r.envelope);assert(bytes.length<=maxBytes,'remote_checkpoint_too_large');
  const ref=await store.putBlob(bytes);assert.equal(ref.hash,digest(bytes));assert.equal(ref.bytes,bytes.length);staged.push({...r,ref:{hash:ref.hash,bytes:ref.bytes}});
 }
 const now=clock();return (await store.transact(state=>{
  const op=assertRun(state,runId,now);execution(op,context,executionRelease,runId);const recorded=[],skipped=[];
  for(const r of staged){
   const id=r.entry.row.id,a=op.remoteRecognitionAssignments?.[id];let reason=null;
   if(!a||a.taskId!==r.task.taskId||a.claim.assignmentId!==r.claim.assignmentId||a.contextHash!==digest(context))reason='stale_assignment';
   else if(Date.parse(a.claim.expiresAt)<=now)reason='assignment_expired';
   else reason=eligible(op,id,r.entry,context,now);
   if(reason){skipped.push({id,reason});continue;}
   a.progressRef=r.ref;recorded.push(id);
  }
  return{recorded,skipped};
 })).result;
}
export async function adoptRemoteRecognitionBatch(store,results,{runId,context,executionRelease,bank,fixedAssets,executionPolicy,clock=Date.now}={}){
 assert(Array.isArray(results)&&results.length>0&&results.length<=40,'remote_batch_limit');assert.equal(new Set(results.map(r=>r.entry.row.id)).size,results.length,'remote_batch_duplicate');assert.equal(executionRelease,context.release,'remote_coordinator_package_mismatch');
 const staged=[];
 for(const r of results){
  const accepted=acceptRemoteRecognition(r.task,r.claim,r.envelope,{entry:r.entry,context,hydrated:r.hydrated,executionRelease,bank,fixedAssets,executionPolicy,originals:r.originals,now:clock()}),key=recognitionSourceBinding(r.entry,context),bytes=encode({version:1,key,hydrated:r.hydrated,adopted:accepted.report});
  assert(bytes.length<=maxBytes,'remote_checkpoint_too_large');const blob=await store.putBlob(bytes);assert.equal(blob.hash,digest(bytes));assert.equal(blob.bytes,bytes.length);
  staged.push({...r,key,ref:{version:1,key,hash:blob.hash,bytes:blob.bytes,remoteTaskId:r.task.taskId,remoteAssignmentId:r.claim.assignmentId}});
 }
 const now=clock();const receipt=await store.transact(state=>{
  const op=assertRun(state,runId,now);execution(op,context,executionRelease,runId);const checkpointed=[],skipped=[];
  for(const r of staged){const id=r.entry.row.id,a=op.remoteRecognitionAssignments?.[id];let reason=null;
   if(!a||a.taskId!==r.task.taskId||a.claim.assignmentId!==r.claim.assignmentId||a.contextHash!==digest(context))reason='stale_assignment';
   else if(Date.parse(a.claim.expiresAt)<=now)reason='assignment_expired';
   else reason=eligible(op,id,r.entry,context,now);
   if(reason){skipped.push({id,reason});continue;}
   op.candidates[id].prepared.recognitionCheckpoint=r.ref;delete op.remoteRecognitionAssignments[id];checkpointed.push(id);
  }
  return{checkpointed,skipped};
 });return receipt.result;
}
