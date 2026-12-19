import fs from 'node:fs/promises';import assert from 'node:assert/strict';import {spawnSync} from 'node:child_process';
await fs.mkdir('probe-private',{recursive:true});const trials=[],env=Object.fromEntries(['PATH','HOME','LANG','SystemRoot','TMPDIR','TEMP','TMP'].filter(k=>process.env[k]).map(k=>[k,process.env[k]]));
for(const [trial,mode]of ['before','fixed','fixed','before'].entries()){
 const r=spawnSync(process.execPath,['--max-old-space-size=3072','--expose-gc','profile-store-equality-run.mjs',mode],{env:{...env,STORAGE_PROFILE_TRIAL:String(trial)},encoding:'utf8',maxBuffer:4*1024*1024,timeout:240000});
 await fs.writeFile('probe-private/equality-'+trial+'.private.log',(r.stdout??'')+(r.stderr??''));assert.equal(r.status,0,'isolated_store_trial_failed');
 const result=JSON.parse(await fs.readFile('probe-private/memory-'+mode+'.private.json'));assert.equal(result.status,'verified');assert.equal(result.claims,4);assert(result.maxRssKiB<3*1024*1024);trials.push({trial,...result});
}
assert.equal(new Set(trials.map(t=>t.finalStateHash)).size,1,'business_state_changed_between_methods');
const plan=JSON.parse(await fs.readFile('store-equality-delta-plan.json')),proof={status:'verified_lab_only',candidate:plan.after,baseline:plan.before,trials,businessStateIdentical:true,note:'ABBA full-size offline save replay. No production storage change; no recognition or source requests.',sourceCalls:0,paidRequests:0,aiCalls:0,discordCalls:0,productionWrites:0};
await fs.writeFile('probe-private/soak.private.json',JSON.stringify(proof));console.log(JSON.stringify(proof));
