import fs from 'node:fs/promises';import assert from 'node:assert/strict';
const [serial,left,right]=await Promise.all(['serial','left','right'].map(async n=>JSON.parse(await fs.readFile('results/recognition-'+n+'.json'))));
for(const r of [serial,left,right]){assert.equal(r.workersPerMachine,2);assert.equal(r.status,'completed');assert(!r.memory.exceeded&&!r.memory.error);}
assert.equal(serial.rows.length,4);assert.equal(left.rows.length,2);assert.equal(right.rows.length,2);
const parallel=[...left.rows,...right.rows];assert.equal(new Set(parallel.map(r=>r.fixture)).size,4);
for(const r of serial.rows){const p=parallel.find(p=>p.fixture===r.fixture);assert(p);assert.equal(p.sha256,r.sha256);assert.deepEqual(p.result,r.result,r.fixture+'_recognition_difference');}
const span=rs=>Math.max(...rs.map(r=>Date.parse(r.finishedAt)))-Math.min(...rs.map(r=>Date.parse(r.startedAt)));
const overall=rs=>Math.max(...rs.map(r=>Date.parse(r.finishedAt)))-Math.min(...rs.map(r=>Date.parse(r.jobStartedAt)));
const report={status:'parallel_recognition_exactly_matched',fixtures:4,singleMachineTwoWorkersMs:serial.elapsedMs,twoMachineRecognitionSpanMs:span([left,right]),twoMachineMaxWorkerMs:Math.max(left.elapsedMs,right.elapsedMs),singleMachineIncludingSetupMs:overall([serial]),parallelIncludingSetupMs:overall([left,right]),resultsIdentical:true,sourceCalls:0,paidRequests:0,aiCalls:0,discordCalls:0,productionWrites:0,limitations:['Four fixed images, one trial; each machine keeps the existing two concurrent item workers, comparing2totalworkers to4totalworkers. Not a guarantee of production latency.','No shared production writes, pricing, notifications or delivery are exercised by this recognition-only trial.','A smaller recognition span does not solve shared save contention.']};
await fs.writeFile('results/parallel-comparison.json',JSON.stringify(report,null,2));console.log(JSON.stringify(report));
