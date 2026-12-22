import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {ObjectSnapshotStore as Before} from './baseline/cloud-state/object-store.mjs';
import {ObjectSnapshotStore as After} from './app/cloud-state/object-store.mjs';
import {commitGateKey} from './app/cloud-state/commit-gate.mjs';
const wait=ms=>new Promise(r=>setTimeout(r,ms));
async function trial(Store,prefetch){
 const objects=new Map();let seq=0;const t={async get(k){await wait(k.startsWith('blobs/')?12:2);const o=objects.get(k);return o?{bytes:Buffer.from(o.bytes),etag:o.etag}:null;},async putIf(k,b,c){await wait(2);const old=objects.get(k);if(c.absent?old:old?.etag!==c.etag)throw Object.assign(Error('precondition_failed'),{code:'precondition_failed'});const etag=String(++seq);objects.set(k,{bytes:Buffer.from(b),etag});return{etag};}};t.getCommitGate=()=>t.get(commitGateKey);t.putCommitGate=(b,c)=>t.putIf(commitGateKey,b,c);
 const seed=new Store(t,{compressSnapshots:true});await seed.initialize();await seed.transact(d=>{d.metadata.hourly={records:{},budgets:{details:[]},lease:{runId:'analyzer'},collectionLease:{runId:'collector'},outbox:{held:{id:'held',status:'unknown'}}};for(let i=0;i<64;i++)d.metadata.hourly.records[i]={id:String(i),history:('old-'+i).repeat(120000)};});
 const opts={compressSnapshots:true,cacheSnapshots:true,reuseBlobs:true,maxBlobCacheBytes:32*1024*1024,serializeCommits:true,...(prefetch?{prefetchBeforeGate:true}:{})},writers=Array.from({length:3},()=>new Store(t,opts)),held=[];
 for(const w of writers){w.commitGate.wait=()=>wait(2);const run=w.commitGate.run.bind(w.commitGate);w.commitGate.run=work=>run(async check=>{const start=performance.now();try{return await work(check);}finally{held.push(performance.now()-start);}});}
 const start=performance.now();await Promise.all(writers.map((w,i)=>w.transact(d=>{d.metadata.hourly.budgets.details.push('item-'+i);d.metadata['worker'+i]='done';})));const elapsedMs=performance.now()-start,data=(await seed.read()).data;
 assert.equal(data.metadata.hourly.budgets.details.length,3);assert.equal(new Set(data.metadata.hourly.budgets.details).size,3);assert.equal(data.metadata.hourly.records['63'].history,('old-63').repeat(120000));assert.equal(data.metadata.hourly.outbox.held.status,'unknown');assert.equal(data.metadata.hourly.lease.runId,'analyzer');assert.equal(data.metadata.hourly.collectionLease.runId,'collector');assert.equal(JSON.parse(objects.get(commitGateKey).bytes).owner,null);
 return{prefetch,elapsedMs,gateHeldMs:held.reduce((a,b)=>a+b,0),gateWaitMs:writers.reduce((n,w)=>n+w.commitGate.stats.waitMs,0),data};
}
const trials=[];for(const mode of ['before','after','after','before']){global.gc?.();trials.push({mode,...await trial(mode==='before'?Before:After,mode==='after')});}
for(const r of trials)assert.deepEqual(r.data,trials[0].data);
const mean=(mode,key)=>trials.filter(r=>r.mode===mode).reduce((n,r)=>n+r[key],0)/2;
const report={status:'offline_gate_prefetch_benchmark',beforeElapsedMs:mean('before','elapsedMs'),afterElapsedMs:mean('after','elapsedMs'),beforeHeldMs:mean('before','gateHeldMs'),afterHeldMs:mean('after','gateHeldMs'),sameFinalState:true,maxRssKiB:process.resourceUsage().maxRSS,measurements:trials.map(({data,...r})=>r),sourceCalls:0,paidRequests:0,aiCalls:0,discordCalls:0,productionWrites:0,limitations:['Synthetic network latency and64large history records (~45MiB), with segmented storage; not a production end-to-end speed guarantee.','Only immutable prefetch moves outside the existing gate; HEAD is still read and checked under ownership.']};
assert(report.afterHeldMs<report.beforeHeldMs,'prefetch_did_not_reduce_gate_occupancy');assert(report.maxRssKiB<3*1024*1024);await fs.mkdir('probe-private',{recursive:true});await fs.writeFile('probe-private/gate-benchmark.json',JSON.stringify(report));console.log(JSON.stringify(report));
