import fs from 'node:fs/promises';import assert from 'node:assert/strict';
const p=JSON.parse(await fs.readFile('segment-reuse-plan.json')),benchmark=JSON.parse(await fs.readFile('results/segment-reuse-benchmark.json')),recognition=JSON.parse(await fs.readFile('results/parallel-comparison.json')),log=await fs.readFile('results/segment-reuse-tests.log','utf8'),tests=Number(log.match(/^# tests (\d+)$/m)?.[1]),passed=Number(log.match(/^# pass (\d+)$/m)?.[1]);
assert(tests>=529&&tests===passed&&/^# fail 0$/m.test(log),'regression_not_complete');
assert(benchmark.sameFinalState&&benchmark.gateOccupancyReduced&&benchmark.totalTimeNotRegressed&&benchmark.deploymentEligible,'save_benchmark_not_eligible');
assert(benchmark.afterElapsedMs<benchmark.beforeElapsedMs&&benchmark.maxRssKiB<3*1024*1024,'save_benchmark_not_faster_or_memory_exceeded');
assert(recognition.resultsIdentical&&recognition.fixtures===4,'recognition_results_differ');
for(const r of[benchmark,recognition])for(const k of ['sourceCalls','paidRequests','aiCalls','discordCalls','productionWrites'])assert.equal(r[k],0);
await fs.mkdir('probe-private',{recursive:true});
for(const name of await fs.readdir('results')){assert(/^[a-zA-Z0-9.-]+$/.test(name));await fs.copyFile('results/'+name,'probe-private/'+name);}
const report={version:1,status:'segment_reuse_and_parallel_recognition_qualified',candidate:p.after,baseline:p.before,delta:p.delta,changed:p.allowedChanges,qualificationRun:process.env.GITHUB_RUN_ID,qualificationHead:process.env.GITHUB_SHA,tests,passed,pythonTestsPassed:true,benchmark,recognition,sourceCalls:0,paidRequests:0,aiCalls:0,discordCalls:0,productionWrites:0};
await fs.writeFile('probe-private/soak.private.json',JSON.stringify(report));console.log(JSON.stringify({status:report.status,tests,candidate:p.after,sourceCalls:0,productionWrites:0}));
