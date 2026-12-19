// Isolated file-backed replay only; never instantiate a production transport.
import fs from 'node:fs/promises';import assert from 'node:assert/strict';
import {ObjectSnapshotStore} from './app/cloud-state/object-store.mjs';
import {StressFileTransport} from './stress-file-transport.mjs';
const started=performance.now(),cpu=process.cpuUsage(),measurements={};
const record=(name,ms)=>{const x=measurements[name]??={calls:0,totalMs:0,minMs:Infinity,maxMs:0};x.calls++;x.totalMs+=ms;x.minMs=Math.min(x.minMs,ms);x.maxMs=Math.max(x.maxMs,ms);};
function wrap(proto,name,label=name){const original=proto[name];assert.equal(typeof original,'function');proto[name]=async function(...args){const start=performance.now();try{return await original.apply(this,args);}finally{record(label,performance.now()-start);}};}
for(const name of ['read','transact','snapshot'])wrap(ObjectSnapshotStore.prototype,name,'store_'+name);
for(const name of ['get','putIf'])wrap(StressFileTransport.prototype,name,'local_file_'+name);
globalThis.fetch=async()=>{throw Error('isolated_profile_network_forbidden');};
process.argv[2]='fixed';await import('./verify-storage-efficiency.mjs');
const usage=process.cpuUsage(cpu),fixed=JSON.parse(await fs.readFile('probe-private/memory-fixed.private.json'));
assert.equal(fixed.claims,4);assert.equal(fixed.status,'verified');assert(fixed.maxRssKiB<3*1024*1024);
const profile={wallSeconds:(performance.now()-started)/1000,cpuUserSeconds:usage.user/1e6,cpuSystemSeconds:usage.system/1e6,measurements,note:'Nested and queued calls overlap; do not sum method timings. Disk replay excludes production network latency.',sourceCalls:0,paidRequests:0,aiCalls:0,discordCalls:0,productionWrites:0};
await fs.writeFile('probe-private/storage-profile.private.json',JSON.stringify(profile));
const plan=JSON.parse(await fs.readFile('stage-timing-delta-plan.json'));
await fs.writeFile('probe-private/soak.private.json',JSON.stringify({candidate:plan.after,baseline:plan.before,fixed,profile,sourceCalls:0,productionWrites:0,paidRequests:0}));
console.log(JSON.stringify({event:'isolated_storage_cpu_profile',...profile}));
