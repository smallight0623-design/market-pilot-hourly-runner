// Lab only: compare faithful native clones of a verified JSON state.
// No replacement is made in the application or production transport.
import fs from 'node:fs/promises';import assert from 'node:assert/strict';import {serialize,deserialize} from 'node:v8';import {createHash} from 'node:crypto';
import {ObjectSnapshotStore} from './app/cloud-state/object-store.mjs';import {StressFileTransport} from './stress-file-transport.mjs';
globalThis.fetch=async()=>{throw Error('isolated_clone_profile_network_forbidden');};
const store=new ObjectSnapshotStore(new StressFileTransport('stress-fixture/objects'),{compressSnapshots:true,cacheSnapshots:true,maxBlobCacheBytes:32*1024*1024});
const source=(await store.read()).data,hash=x=>createHash('sha256').update(JSON.stringify(x)).digest('hex'),expected=hash(source),trials=[];
const cloneV8=x=>deserialize(serialize(x)),methods={structured:structuredClone,v8:cloneV8};
for(const method of Object.values(methods)){
 const x={negativeZero:-0,holes:Array(2),nested:{value:'繁體中文'}};x.holes[1]='present';const copy=method(x);assert(Object.is(copy.negativeZero,-0));assert(!Object.hasOwn(copy.holes,0));copy.nested.value='changed';assert.equal(x.nested.value,'繁體中文');
}
for(const name of ['structured','v8','v8','structured','structured','v8','v8','structured']){
 global.gc();const cpu=process.cpuUsage(),start=performance.now();let copy=methods[name](source);const seconds=(performance.now()-start)/1000,used=process.cpuUsage(cpu);
 assert.equal(hash(copy),expected);copy.metadata.hourly.sourceCursor=(source.metadata.hourly.sourceCursor??0)+1;assert.notEqual(copy.metadata.hourly.sourceCursor,source.metadata.hourly.sourceCursor);copy=null;
 const beforeGc=performance.now();global.gc();trials.push({method:name,seconds,cpuUserSeconds:used.user/1e6,cpuSystemSeconds:used.system/1e6,gcSeconds:(performance.now()-beforeGc)/1000,maxRssKiB:process.resourceUsage().maxRSS});
}
assert.equal(hash(source),expected);const maxRssKiB=process.resourceUsage().maxRSS;assert(maxRssKiB<3*1024*1024,'clone_profile_exceeded_original_memory_guard');
const report={status:'verified_lab_only',stateHash:expected,trials,maxRssKiB,note:'Same verified state, ABBA order; clone timing excludes correctness hashing. No application change or production speed claim.',sourceCalls:0,paidRequests:0,aiCalls:0,discordCalls:0,productionWrites:0};
await fs.mkdir('probe-private',{recursive:true});await fs.writeFile('probe-private/clone-profile.private.json',JSON.stringify(report));await fs.writeFile('probe-private/soak.private.json',JSON.stringify(report));console.log(JSON.stringify(report));
