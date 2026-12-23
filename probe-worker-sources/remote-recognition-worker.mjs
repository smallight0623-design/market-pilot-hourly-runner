// Not connected to production. Worker capabilities are immutable blob IO only.
import assert from 'node:assert/strict';
import {canonical,digest} from '../cloud-state/storage.mjs';
import {validateAdoptedReport,pendingFixedReview,runAdoptedRecognition} from '../recognition/runtime.mjs';
import {validateRemoteAssignment} from './remote-recognition-contract.mjs';
const maxResultBytes=5*1024*1024;
const clone=v=>JSON.parse(JSON.stringify(canonical(v)));
function checkReport(report,task,originals){
 assert.equal(report?.version,1);assert.equal(report.method,'adopted-local-v1');assert.equal(report.networkCalls,0);
 assert(Array.isArray(report.images)&&report.images.length===originals.length,'remote_worker_image_count');
 let deferred=false;const prefix=[];
 for(const [n,r]of report.images.entries()){
  assert.equal(r.imageIndex,n+1);assert.equal(r.sourceSha256,task.images[n].sha256,'remote_worker_source');
  if(r.status==='time_budget_deferred'){deferred=true;continue;}
  assert(!deferred,'remote_worker_deferred_order');prefix.push(r);
 }
 validateAdoptedReport({...report,images:prefix},originals,task.bank,task.fixedAssets);
 if(report.complete===true)assert(report.timedOut===false&&report.images.every(r=>r.status==='completed'&&r.skins?.fixedReview?.coverageComplete===true)&&!pendingFixedReview(report),'remote_worker_false_completion');
 return report;
}
export {checkReport as validateRemoteWorkerReport};
export async function executeRemoteRecognition({task,claim,resumeReference=null},{executionRelease,executionPolicy,readBlob,putBlob,recognize=runAdoptedRecognition,python='python3',clock=Date.now,beforeStart=()=>true}={}){
 validateRemoteAssignment(task,claim,{executionRelease,now:clock()});
 assert.equal(task.executionPolicy,executionPolicy,'remote_worker_policy');
 assert.equal(await beforeStart(),true,'remote_worker_paused');
 const originals=[];let total=0;
 for(const image of task.images){const bytes=await readBlob(image.sha256,12*1024*1024);assert(Buffer.isBuffer(bytes)&&bytes.length>0&&bytes.length<=12*1024*1024&&digest(bytes)===image.sha256,'remote_worker_image_bytes');total+=bytes.length;assert(total<=40*1024*1024,'remote_worker_input_budget');originals.push({bytes});}
 assert.equal(total,task.totalBytes,'remote_worker_input_size');
 let resume=null;
 if(resumeReference){
  assert(/^[a-f0-9]{64}$/.test(resumeReference.hash??'')&&Number.isSafeInteger(resumeReference.bytes)&&resumeReference.bytes>0&&resumeReference.bytes<=maxResultBytes,'remote_worker_resume_reference');
  const bytes=await readBlob(resumeReference.hash,maxResultBytes);assert(Buffer.isBuffer(bytes)&&bytes.length===resumeReference.bytes&&digest(bytes)===resumeReference.hash,'remote_worker_resume_checksum');
  const old=JSON.parse(bytes);assert(old.version===1&&old.taskId===task.taskId&&old.executionRelease===task.executionRelease&&old.executionPolicy===task.executionPolicy,'remote_worker_resume_identity');
  checkReport(old.report,task,originals);resume=old.report;
 }
 validateRemoteAssignment(task,claim,{executionRelease,now:clock()});assert.equal(await beforeStart(),true,'remote_worker_paused');
 let report;
 if(resume?.complete===true)report=resume;
 else{
  // Reserve the unchanged 900-second recognition budget and time to save it.
  assert(Date.parse(claim.expiresAt)-clock()>=930000,'remote_worker_claim_time');
  report=await recognize(originals,{productId:task.productId,python,maxSeconds:900,skinBank:task.bank,readProfileStatistics:true,cropRecheck:true,...(pendingFixedReview(resume)?{resumeReport:resume}:{})});
 }
 checkReport(report,task,originals);
 const envelope=clone({version:1,taskId:task.taskId,assignmentId:claim.assignmentId,executionRelease:task.executionRelease,executionPolicy:task.executionPolicy,report});
 const bytes=Buffer.from(JSON.stringify(envelope));assert(bytes.length<=maxResultBytes,'remote_worker_result_size');
 // Partial work is saved as progress only. It cannot pass coordinator admission.
 const saved=await putBlob(bytes);assert(saved.hash===digest(bytes)&&saved.bytes===bytes.length,'remote_worker_result_receipt');
 return {taskId:task.taskId,assignmentId:claim.assignmentId,status:report.complete===true?'completed':'progress',result:{hash:saved.hash,bytes:saved.bytes}};
}
export async function runRemoteRecognitionPair(assignments,io){
 assert(Array.isArray(assignments)&&assignments.length>=1&&assignments.length<=2,'remote_worker_pair_limit');assert.equal(new Set(assignments.map(a=>a.task.taskId)).size,assignments.length,'remote_worker_duplicate_task');
 for(const a of assignments)validateRemoteAssignment(a.task,a.claim,{executionRelease:io.executionRelease,now:(io.clock??Date.now)()});
 // Await both even when one fails; no orphan model process on a sibling error.
 return Promise.allSettled(assignments.map(a=>executeRemoteRecognition(a,io)));
}
