import test from'node:test';import assert from'node:assert/strict';import{verifiedReport}from'./verify-report-output.mjs';
test('report preparation or empty data cannot masquerade as successful Discord delivery',()=>{for(const status of ['sent','already_sent'])assert.equal(verifiedReport({status,messageId:'1576818992511721482',channel:'1574309598859497472'}).status,status);for(const v of [{status:'no_weekly_data'},{status:'report_prepared'},{status:'sent',messageId:'bad',channel:'1574309598859497472'}])assert.throws(()=>verifiedReport(v),/not_confirmed/);});

import {readFileSync} from 'node:fs';
test('report jobs have one clock-owned scheduling path and explicit publication modes',()=>{for(const name of ['facebook-weekly','market-weekly']){const workflow=readFileSync(new URL('./.github/workflows/'+name+'.yml',import.meta.url),'utf8');assert.match(workflow,/workflow_dispatch:/);assert.doesNotMatch(workflow,/\bschedule:|github\.event\.schedule/);assert.match(workflow,/if: inputs\.mode == 'publish'/);assert.match(workflow,/verify-report-output\.mjs/);}});

test('an uncertain calibration cannot masquerade as a fully successful report',()=>assert.throws(()=>verifiedReport({status:'sent',messageId:'1576818992511721482',channel:'1574309598859497472',calibrationRequiresReview:true}),/calibration_requires_review/));
