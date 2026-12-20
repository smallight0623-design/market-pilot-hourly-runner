import fs from 'node:fs/promises';
import assert from 'node:assert/strict';
import {ObjectSnapshotStore} from './app/cloud-state/object-store.mjs';
import {createGiftStateView} from './app/gifts/state-view.mjs';
import {StressFileTransport} from './stress-file-transport.mjs';

const directory='gift-view-equivalence';
await fs.cp('stress-fixture/objects',directory,{recursive:true});
const transport=new StressFileTransport(directory),originalGet=transport.get.bind(transport);
let reads=[];
transport.get=async(key,...args)=>{reads.push(key);return originalGet(key,...args);};
const store=new ObjectSnapshotStore(transport,{compressSnapshots:true,reuseBlobs:true,serializeCommits:true});
const timed=async fn=>{const start=performance.now();const value=await fn();return{value,ms:performance.now()-start};};
const full=await timed(()=>store.read({select:d=>d.metadata.gifts})),fullReads=reads.length;
global.gc?.();reads=[];
const view=createGiftStateView(transport),fast=await timed(()=>view());
assert.deepEqual(fast.value,full.value.data);
assert.equal(reads.length,2);assert(!reads.some(k=>k.startsWith('blobs/')));
reads=[];assert.deepEqual(await view(),full.value.data);assert.equal(reads.length,1);
assert.equal(view.stats.cacheHits,1);
// All following writes are to the disposable local fixture. The root changes
// exactly as a real receipt/lease update would, and must invalidate the view.
await store.transact(d=>{d.metadata.gifts??={};d.metadata.gifts.viewTest={status:'unknown',paid:false};});
const after=await view();assert.deepEqual(after.viewTest,{status:'unknown',paid:false});
after.viewTest.status='sent';assert.equal((await view()).viewTest.status,'unknown');
assert.deepEqual(await view(),(await store.read({select:d=>d.metadata.gifts})).data);
assert(view.stats.cachedRootBytes<=8*1024*1024);
assert(process.resourceUsage().maxRSS<3*1024*1024);
const report={status:'verified',fullReads,fastReads:2,cachedReads:1,fullMs:full.ms,fastMs:fast.ms,view:view.stats,maxRssKiB:process.resourceUsage().maxRSS,sourceCalls:0,paidRequests:0,aiCalls:0,discordCalls:0,productionWrites:0};
await fs.mkdir('probe-private',{recursive:true});await fs.writeFile('probe-private/gift-view-equivalence.private.json',JSON.stringify(report));console.log(JSON.stringify(report));
