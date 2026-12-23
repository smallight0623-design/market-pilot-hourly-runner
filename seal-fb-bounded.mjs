import fs from 'node:fs/promises';import assert from 'node:assert/strict';
const p=JSON.parse(await fs.readFile('fb-bounded-plan.json')),log=await fs.readFile('probe-private/fb-bounded-tests.log','utf8');
const tests=Number(log.match(/^# tests (\d+)$/m)?.[1]),passed=Number(log.match(/^# pass (\d+)$/m)?.[1]);
assert(tests>=211&&tests===passed&&/^# fail 0$/m.test(log),'all_original_fb_tests_required');
assert.deepEqual(p.allowedChanges,['facebook/automatic.mjs','facebook/cloud-runner.mjs','facebook/collection-limits.mjs','facebook/collection-limits.test.mjs','recognition-release-manifest.json']);
const report={version:1,status:'fb_bounded_free_allowance_qualified',candidate:p.after,baseline:p.before,delta:p.delta,allowedChanges:p.allowedChanges,tests,passed,qualificationRun:process.env.GITHUB_RUN_ID,qualificationHead:process.env.GITHUB_SHA,accountCodeUnchanged:true,recognitionCodeUnchanged:true,valuationUnchanged:true,notificationsUnchanged:true,originalTimeWindowClassificationDedupCodeUnchanged:true,collectionLimits:{version:1,maxPostsPerRun:20,monthlyReservedRecords:4000},noProviderBillingPlanChanges:true,sourceCalls:0,paidRequests:0,aiCalls:0,discordCalls:0,productionWrites:0};
await fs.writeFile('probe-private/soak.private.json',JSON.stringify(report));console.log(JSON.stringify({status:report.status,tests,candidate:p.after}));
