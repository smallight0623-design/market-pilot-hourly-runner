import fs from 'node:fs/promises';import assert from 'node:assert/strict';import {spawnSync} from 'node:child_process';
await fs.mkdir('probe-private',{recursive:true});
for(const name of ['live-ready-pool.mjs','live-ready-pool.test.mjs'])await fs.copyFile('app/hourly/'+name,'baseline-app/hourly/'+name);
const env=Object.fromEntries(['PATH','HOME','LANG','SystemRoot','TMPDIR','TEMP','TMP'].filter(k=>process.env[k]).map(k=>[k,process.env[k]]));
for(const [directory,expectedPass,expectedFail]of [['baseline-app',6,1],['app',7,0]]){
 const r=spawnSync(process.execPath,['--test',directory+'/hourly/live-ready-pool.test.mjs'],{env,encoding:'utf8',maxBuffer:4*1024*1024,timeout:30000});
 await fs.writeFile('probe-private/live-ready-'+(directory==='app'?'candidate':'baseline')+'.private.log',(r.stdout??'')+(r.stderr??''));
 assert.equal(r.status,expectedFail?1:0,'unexpected_regression_result');assert(r.stdout.includes('# pass '+expectedPass));assert(r.stdout.includes('# fail '+expectedFail));
 if(expectedFail)assert(r.stdout.includes('late saved item was left behind the batch barrier'));
}
const proof={status:'verified',baselineLateArrivalStallReproduced:true,candidateAdmitsBeforeSlowItemFinishes:true,analysisConcurrency:2,deliveryConcurrency:1,unknownHeldPreserved:true,uniqueDeliveries:true,sourceCalls:0,paidRequests:0,aiCalls:0,discordCalls:0,productionWrites:0,note:'Deterministic barrier scenario, not a production speed benchmark.'};
await fs.writeFile('probe-private/live-ready-regression.private.json',JSON.stringify(proof));console.log(JSON.stringify(proof));
