import fs from 'node:fs/promises';import assert from 'node:assert/strict';import{spawn}from'node:child_process';
const plan=JSON.parse(await fs.readFile('save-read-delta-plan.json')),samples=[];
for(const [i,mode]of ['before','fixed','fixed','before'].entries()){
 const stdout=await fs.open(process.env.RUNNER_TEMP+'/owned-cache-'+i+'.private.log','w'),stderr=await fs.open(process.env.RUNNER_TEMP+'/owned-cache-'+i+'.private.stderr.log','w');
 try{const code=await new Promise((resolve,reject)=>{const child=spawn(process.execPath,['--max-old-space-size=3072','--expose-gc','verify-storage-efficiency.mjs',mode],{stdio:['ignore',stdout.fd,stderr.fd],env:process.env});child.once('error',reject);child.once('close',resolve);});assert.equal(code,0,'isolated_memory_sample_failed_'+i);}finally{await stdout.close();await stderr.close();}
 const b=await fs.readFile('probe-private/memory-'+mode+'.private.json'),r=JSON.parse(b);assert.equal(r.status,'verified');assert.equal(r.claims,4);assert(r.maxRssKiB<3*1024*1024,'memory_limit');for(const k of ['sourceCalls','paidRequests','aiCalls','discordCalls','productionWrites'])assert.equal(r[k],0);await fs.writeFile('probe-private/owned-cache-sample-'+i+'.private.json',b);samples.push(r);console.log(JSON.stringify({sample:i,mode,seconds:r.elapsedSeconds,maxRssKiB:r.maxRssKiB,verifiedClaims:r.claims}));
}
const mean=xs=>xs.reduce((a,b)=>a+b,0)/xs.length,baseline=samples.filter(x=>x.mode==='before'),fixed=samples.filter(x=>x.mode==='fixed'),baselineSeconds=mean(baseline.map(x=>x.elapsedSeconds)),candidateSeconds=mean(fixed.map(x=>x.elapsedSeconds));
const report={candidate:plan.after,baseline:plan.before,baselineExit:0,fixed:fixed.reduce((a,b)=>a.maxRssKiB>b.maxRssKiB?a:b),benchmark:{order:['before','fixed','fixed','before'],baselineSeconds,candidateSeconds,reductionFraction:1-candidateSeconds/baselineSeconds,samples},sourceCalls:0,productionWrites:0,paidRequests:0};
const readSamples=[];
for(const [i,mode]of ['before','fixed','fixed','before'].entries()){
 const out=await fs.open(process.env.RUNNER_TEMP+'/card-read-'+i+'.private.log','w');
 try{const code=await new Promise((resolve,reject)=>{const child=spawn(process.execPath,['--max-old-space-size=3072','--expose-gc','verify-card-read-cost.mjs',mode],{stdio:['ignore',out.fd,out.fd],env:process.env});child.once('error',reject);child.once('close',resolve);});assert.equal(code,0,'isolated_card_read_sample_failed_'+i);}finally{await out.close();}
 const r=JSON.parse(await fs.readFile('probe-private/card-read-'+mode+'.private.json'));assert.equal(r.status,'verified');assert.equal(r.reads,24);assert(r.maxRssKiB<3*1024*1024);readSamples.push(r);console.log(JSON.stringify({event:'card_read_sample',sample:i,mode,seconds:r.elapsedSeconds,maxRssKiB:r.maxRssKiB,reads:r.reads}));
}
report.cardReads={order:['before','fixed','fixed','before'],baselineSeconds:mean(readSamples.filter(x=>x.mode==='before').map(x=>x.elapsedSeconds)),candidateSeconds:mean(readSamples.filter(x=>x.mode==='fixed').map(x=>x.elapsedSeconds)),samples:readSamples};
await fs.writeFile('probe-private/soak.private.json',JSON.stringify(report));console.log(JSON.stringify({status:'same_fixture_comparison_verified',baselineSeconds,candidateSeconds,reductionFraction:report.benchmark.reductionFraction,maxCandidateRssKiB:report.fixed.maxRssKiB}));
