import fs from 'node:fs/promises';import assert from 'node:assert/strict';import os from 'node:os';import{createHash}from'node:crypto';
import{runAdoptedRecognition}from'./app/recognition/runtime.mjs';import{trackOwnedMemory}from'./probe-owned-memory.mjs';
import{scalePlan}from'./recognition-scale-policy.mjs';import{assertEquivalentRecognition}from'./recognition-result-comparison.mjs';
const [machines,machine]=process.argv.slice(2).map(Number),plan=scalePlan(machines),allocation=plan.allocation[machine];assert(allocation);
for(const k of ['R2_ACCESS_KEY_ID','R2_SECRET_ACCESS_KEY','OPENAI_API_KEY','SCRAPPEY_API_KEY','DISCORD_TOKEN'])assert(!process.env[k],'probe_credentials_present');
const sha=b=>createHash('sha256').update(b).digest('hex'),referenceBytes=await fs.readFile('reference/recognition-serial.json');
assert.match(process.env.REFERENCE_SHA??'',/^[a-f0-9]{64}$/);assert.equal(sha(referenceBytes),process.env.REFERENCE_SHA);
const reference=JSON.parse(referenceBytes),patch=JSON.parse(await fs.readFile('probe-private/auxiliary-patch.json'));
assert.equal(reference.status,'completed');assert.equal(reference.executionPolicy,'complete-selected-auxiliary-v1');assert.deepEqual(patch,reference.executionPatch);assert.equal(reference.rows.length,4);assert(!reference.memory.exceeded&&!reference.memory.error);
const startedAt=new Date().toISOString(),start=performance.now(),rows=[],memory=trackOwnedMemory({limitBytes:Math.min(8*1024**3,Math.floor(os.totalmem()/2)),rssLimitBytes:Math.min(8*1024**3,Math.floor(os.totalmem()/2))});let status='completed',failure=null;
try{
 const outcomes=await Promise.allSettled(allocation.tasks.map(async task=>{
  const expected=reference.rows.find(r=>r.fixture===task.fixture);assert(expected);
  const bytes=await fs.readFile('app/recognition/fixtures/'+task.fixture);assert.equal(sha(bytes),expected.sha256);
  const at=new Date().toISOString(),raw=await runAdoptedRecognition([{bytes}],{productId:'offline-'+reference.rows.indexOf(expected),python:process.env.RECOGNITION_PYTHON,maxSeconds:900,readProfileStatistics:true,skinBank:reference.bank});
  assert(raw.complete&&!raw.timedOut&&raw.networkCalls===0&&raw.images.length===1,'recognition_incomplete');assert(raw.images[0].skins?.fixedReview?.coverageComplete!==false,'fixed_review_incomplete');
  const diagnostics=assertEquivalentRecognition(raw,expected.result);memory.assertHealthy();
  rows.push({...task,sha256:expected.sha256,startedAt:at,finishedAt:new Date().toISOString(),qualityMatched:true,diagnostics,result:raw});
 }));for(const outcome of outcomes)if(outcome.status==='rejected')throw outcome.reason;
}catch(e){status='failed';failure=String(e.message).slice(0,400);process.exitCode=1;}
finally{
 const usage=await memory.stop();if(usage.exceeded||usage.error){status='failed';failure='memory_guard_failed';process.exitCode=1;}
 const report={version:1,machines,machine,status,failure,startedAt,finishedAt:new Date().toISOString(),elapsedMs:performance.now()-start,referenceSha:sha(referenceBytes),executionPatch:patch,bank:reference.bank,hardware:{logicalCpus:os.cpus().length,cpu:os.cpus()[0]?.model,totalMemoryBytes:os.totalmem()},memory:usage,rows,synthetic:true,sourceCalls:0,paidRequests:0,aiCalls:0,discordCalls:0,productionWrites:0};
 await fs.writeFile('probe-private/scale-'+machine+'.json',JSON.stringify(report));console.log(JSON.stringify({machine,status,completed:rows.length,elapsedMs:report.elapsedMs,memory:usage,productionWrites:0}));
}
