// Offline contract only. No production caller, storage writer or Discord sender.
import assert from 'node:assert/strict';
import {canonical,digest} from '../cloud-state/storage.mjs';
import {validateAdoptedReport,pendingFixedReview} from '../recognition/runtime.mjs';
const hash=v=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
const clean=v=>JSON.parse(JSON.stringify(canonical(v)));
export function recognitionSourceBinding(entry,context){
 return digest({version:1,row:entry.row,capture:entry.capture,publishedAt:entry.publishedAt,requestReason:entry.requestReason??null,context});
}
export function createRemoteRecognitionTask(entry,context,hydrated,{executionRelease,bank,fixedAssets,executionPolicy,now=Date.now()}={}){
 assert(hash(context?.release)&&hash(executionRelease),'remote_release_identity');
 assert(typeof entry.row?.id==='string'&&/^\d+$/.test(entry.row.id)&&hash(entry.row.contentHash),'remote_source_identity');
 const observed=Date.parse(entry.capture?.observedAt);assert(Number.isFinite(observed)&&observed<=now&&now-observed<=86400000,'remote_source_expired');
 assert(bank?.version===1&&['metadataHash','npzHash','fingerprint'].every(k=>hash(bank[k]))&&Number.isSafeInteger(bank.referenceCount)&&bank.referenceCount>0,'remote_bank_identity');
 assert(hash(fixedAssets?.manifestHash)&&hash(fixedAssets?.supplementHash),'remote_fixed_assets');
 assert(typeof executionPolicy==='string'&&executionPolicy.length>0&&executionPolicy.length<=100,'remote_execution_policy');
 const urls=[...new Set(entry.capture.images.map(i=>i.url))].slice(0,20);
 assert(Array.isArray(hydrated?.images)&&hydrated.images.length>0&&hydrated.images.length===urls.length&&hydrated.images.every((i,n)=>i.url===urls[n]&&hash(i.sha256)),'remote_images_identity');
 assert(Number.isSafeInteger(hydrated.totalBytes)&&hydrated.totalBytes>0&&hydrated.totalBytes<=40*1024*1024,'remote_image_budget');
 const value=clean({version:1,productId:entry.row.id,sourceBinding:recognitionSourceBinding(entry,context),sourceObservedAt:entry.capture.observedAt,sourceRelease:context.release,executionRelease,executionPolicy,bank,fixedAssets,images:hydrated.images.map(i=>({sha256:i.sha256})),totalBytes:hydrated.totalBytes});
 return {...value,taskId:digest(value)};
}
function validateTask(task){const {taskId,...body}=task;assert(hash(taskId)&&digest(body)===taskId,'remote_task_checksum');}
export function validateRemoteAssignment(task,claim,{executionRelease,now=Date.now()}={}){
 validateTask(task);assert.equal(task.executionRelease,executionRelease,'remote_worker_release');
 const observed=Date.parse(task.sourceObservedAt);assert(Number.isFinite(observed)&&observed<=now&&now-observed<=86400000,'remote_source_expired');
 const expected=assignRemoteRecognition(task,{batchId:claim.batchId,owner:claim.owner,generation:claim.generation,expiresAt:claim.expiresAt,now});
 assert.deepEqual(claim,expected,'remote_assignment_checksum');return task;
}
export function assignRemoteRecognition(task,{batchId,owner,generation,expiresAt,now=Date.now()}={}){
 validateTask(task);assert(typeof batchId==='string'&&/^[a-zA-Z0-9_-]{1,100}$/.test(batchId)&&typeof owner==='string'&&/^[a-zA-Z0-9_-]{1,100}$/.test(owner),'remote_assignment_identity');
 assert(Number.isSafeInteger(generation)&&generation>=1,'remote_assignment_generation');
 const expiry=Date.parse(expiresAt);assert(Number.isFinite(expiry)&&expiry>now&&expiry-now<=30*60000,'remote_assignment_expiry');
 const value={version:1,taskId:task.taskId,batchId,owner,generation,expiresAt};return {...value,assignmentId:digest(value)};
}
export function validateRemoteResultBinding(task,claim,envelope,{entry,context,hydrated,executionRelease,bank,fixedAssets,executionPolicy,originals,now=Date.now()}={}){
 validateTask(task);
 const current=createRemoteRecognitionTask(entry,context,hydrated,{executionRelease,bank,fixedAssets,executionPolicy,now});assert.equal(task.taskId,current.taskId,'remote_task_stale');
 const {assignmentId,...body}=claim;assert.equal(assignmentId,digest(body),'remote_assignment_checksum');assert.equal(claim.taskId,task.taskId,'remote_assignment_task');assert(Date.parse(claim.expiresAt)>now,'remote_assignment_expired');
 // Caller supplies the CURRENT claim; old attempts cannot overwrite new work.
 assert.equal(envelope?.version,1);assert.equal(envelope.taskId,task.taskId,'remote_result_task');assert.equal(envelope.assignmentId,assignmentId,'remote_result_fenced');
 assert.equal(envelope.executionRelease,task.executionRelease,'remote_result_release');assert.equal(envelope.executionPolicy,task.executionPolicy,'remote_result_policy');
 assert(Array.isArray(originals)&&originals.length===task.images.length&&originals.every((i,n)=>Buffer.isBuffer(i.bytes)&&i.bytes.length<=12*1024*1024&&digest(i.bytes)===task.images[n].sha256),'remote_original_bytes');assert.equal(originals.reduce((n,i)=>n+i.bytes.length,0),task.totalBytes,'remote_original_size');
 return envelope;
}
export function acceptRemoteRecognition(task,claim,envelope,options={}){
 validateRemoteResultBinding(task,claim,envelope,options);
 const {originals}=options;
 const report=envelope.report;assert(report?.complete===true&&report.timedOut===false&&report.images?.length===originals.length&&!pendingFixedReview(report)&&report.images.every(i=>i.status==='completed'&&i.skins?.fixedReview?.coverageComplete===true),'remote_result_incomplete');
 validateAdoptedReport(report,originals,task.bank,task.fixedAssets);
 const checked=clean(report);assert(Buffer.byteLength(JSON.stringify(checked))<=5*1024*1024,'remote_result_size');
 // This is evidence only; original coordinator must still hold its write lease
 // and use normal checkpoint/pricing/notification/dedup/publication admission.
 return {taskId:task.taskId,assignmentId:claim.assignmentId,reportHash:digest(checked),report:checked};
}
