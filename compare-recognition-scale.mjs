import fs from'node:fs/promises';import assert from'node:assert/strict';import{createHash}from'node:crypto';
import{scalePlan,scaleSummary}from'./recognition-scale-policy.mjs';import{assertEquivalentRecognition}from'./recognition-result-comparison.mjs';
const plan=scalePlan(Number(process.argv[2])),referenceBytes=await fs.readFile('reference/recognition-serial.json'),reference=JSON.parse(referenceBytes),sha=createHash('sha256').update(referenceBytes).digest('hex');assert.equal(sha,process.env.REFERENCE_SHA);
const reports=await Promise.all(plan.allocation.map(async a=>JSON.parse(await fs.readFile('results/scale-'+a.machine+'.json'))));
for(const r of reports){assert.equal(r.referenceSha,sha);assert.deepEqual(r.executionPatch,reference.executionPatch);assert.deepEqual(r.bank,reference.bank);assert(!r.memory.exceeded&&!r.memory.error);for(const row of r.rows){const expected=reference.rows.find(x=>x.fixture===row.fixture);assert(expected);assert.equal(row.sha256,expected.sha256);assertEquivalentRecognition(row.result,expected.result);}}
const report={...scaleSummary(plan,reports),referenceSha:sha,sourceCalls:0,paidRequests:0,aiCalls:0,discordCalls:0,productionWrites:0,limitations:plan.limitations};
await fs.writeFile('results/scale-summary.json',JSON.stringify(report,null,2));console.log(JSON.stringify(report));
