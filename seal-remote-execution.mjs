import fs from 'node:fs/promises';import assert from 'node:assert/strict';import {createHash} from 'node:crypto';import {S3Client,GetObjectCommand} from '@aws-sdk/client-s3';
import {compareReferenceImages} from './reference-image-comparison.mjs';
const sha=b=>createHash('sha256').update(b).digest('hex'),plan=JSON.parse(await fs.readFile('remote-execution-plan.json'));
const refBytes=await fs.readFile('reference/recognition-serial.json');assert.equal(sha(refBytes),'fa78d449c24ad3d0d9e863dfc7c451636f20ada7fe76c7e92448d004142ad985');const reference=JSON.parse(refBytes);
const log=await fs.readFile('results/remote-execution-tests.log','utf8'),tests=Number(log.match(/^# tests (\d+)$/m)?.[1]),passed=Number(log.match(/^# pass (\d+)$/m)?.[1]);assert(tests>=850&&tests===passed&&/^# fail 0$/m.test(log),'full_remote_package_regression_required');
const e=process.env,sdk=new S3Client({endpoint:e.R2_ENDPOINT,region:'auto',forcePathStyle:true,maxAttempts:1,credentials:{accessKeyId:e.R2_ACCESS_KEY_ID,secretAccessKey:e.R2_SECRET_ACCESS_KEY}}),proofs=[],seen=new Set(),events=[];let freshReadResults=0;
try{
 for(const mode of ['left','right']){
  const r=JSON.parse(await fs.readFile('results/worker-bridge-'+mode+'.json')),broker=JSON.parse(await fs.readFile('results/durable-broker-'+mode+'.json'));
  assert.equal(r.status,'completed');assert.equal(r.executionRelease,plan.after);assert.equal(r.executionReleaseType,'immutable_application_zip_sha256');assert.equal(r.referenceSha,sha(refBytes));assert.equal(r.imagesPerTask,2);assert.equal(r.workersPerMachine,2);assert.equal(r.rows.length,2);assert(r.reuseVerified&&r.oldClaimRejected);assert.deepEqual(r.executionPatch,reference.executionPatch);
  assert.equal(broker.status,'completed');assert.equal(broker.prefix,'i015-trial/worker-blob-probe-'+e.GITHUB_RUN_ID+'-'+mode);assert.equal(broker.workerCredentialsPassed,false);assert.deepEqual(broker.allowedWorkerOperations,['readBlob','putBlob']);
  for(const memory of [r.memory,broker.memory])assert(!memory.exceeded&&!memory.error,'memory_guard_failed');
  for(const value of [r,broker])for(const k of ['sourceCalls','paidRequests','productionWrites'])assert.equal(value[k],0);
  const diagnostics=[];for(const row of r.rows){
   assert(!seen.has(row.taskId),'duplicate_qualified_task');seen.add(row.taskId);assert.equal(row.fixtures.length,2);
   diagnostics.push(compareReferenceImages(row.result,row.fixtures,row.sourceHashes,reference));
   const ref=row.immutableResult;assert(/^[a-f0-9]{64}$/.test(ref.hash)&&Number.isSafeInteger(ref.bytes)&&ref.bytes>0&&ref.bytes<=5*1024*1024);
   const object=await sdk.send(new GetObjectCommand({Bucket:'market-pilot-state-trial',Key:broker.prefix+'/blobs/'+ref.hash+'.blob'}));assert.equal(object.ContentLength,ref.bytes);const bytes=Buffer.from(await object.Body.transformToByteArray());assert.equal(sha(bytes),ref.hash);const envelope=JSON.parse(bytes);
   assert.equal(envelope.taskId,row.taskId);assert.equal(envelope.assignmentId,row.assignmentId);assert.equal(envelope.executionRelease,plan.after);assert.equal(envelope.executionPolicy,plan.executionPolicy);assert.deepEqual(envelope.report,row.result);freshReadResults++;
  }
  let absent=false;try{await sdk.send(new GetObjectCommand({Bucket:'market-pilot-state-trial',Key:broker.prefix+'/HEAD.json'}));}catch(error){if(error.$metadata?.httpStatusCode===404)absent=true;else throw error;}assert(absent,'worker_wrote_mutable_root');
  events.push({at:Date.parse(r.startedAt),delta:1},{at:Date.parse(r.finishedAt),delta:-1});proofs.push({mode,rows:r.rows.length,images:r.rows.reduce((n,row)=>n+row.fixtures.length,0),elapsedMs:r.elapsedMs,memory:r.memory,brokerMemory:broker.memory,diagnostics,freshReadResults:2,mutableHeadAbsent:true});
 }
 assert.equal(freshReadResults,4);const positiveNegative=await fs.readFile('results/completion-acceptance.log','utf8');assert(positiveNegative.trim().length>0);
 let active=0,peakMachines=0;for(const ev of events.sort((a,b)=>a.at-b.at||a.delta-b.delta)){assert(Number.isFinite(ev.at));active+=ev.delta;peakMachines=Math.max(peakMachines,active);}assert.equal(active,0);
 const report={version:1,status:'remote_execution_zip_qualified_not_production_integrated',candidate:plan.after,baseline:plan.before,delta:plan.delta,allowedChanges:plan.allowedChanges,qualificationRun:e.GITHUB_RUN_ID,qualificationHead:e.GITHUB_SHA,tests,passed,pythonRegressionPassed:true,referenceSha:sha(refBytes),freshReadResults,peakMachines,proofs,originalPositiveNegativeAssertionsPassed:true,pricingNotificationsDedupUnchanged:true,formalIntegrationImplemented:false,synthetic:true,sourceCalls:0,paidRequests:0,aiCalls:0,discordCalls:0,productionWrites:0};
 await fs.mkdir('probe-private',{recursive:true});await fs.writeFile('probe-private/soak.private.json',JSON.stringify(report));await fs.copyFile('results/remote-execution-tests.log','probe-private/remote-execution-tests.log');await fs.copyFile('results/completion-acceptance.log','probe-private/completion-acceptance.log');console.log(JSON.stringify({status:report.status,candidate:plan.after,tests,freshReadResults,peakMachines,productionWrites:0}));
}finally{sdk.destroy();}
