import fs from 'node:fs/promises';
import assert from 'node:assert/strict';
import {Readable} from 'node:stream';
import {createHash} from 'node:crypto';
import {StressFileTransport} from './stress-file-transport.mjs';
import {R2Transport} from './app/cloud-state/r2-transport.mjs';
import {ObjectSnapshotStore} from './app/cloud-state/object-store.mjs';
import {createGiftStateView} from './app/gifts/state-view.mjs';
import {createFreeGiftReader} from './app/gifts/free-reader.mjs';
import {runGifts} from './app/gifts/hourly.mjs';
import {reserve,budgetFor} from './app/hourly/policy.mjs';

// Capacity test only: twenty synthetic identities derived from an existing
// saved fixture. It is not new website evidence or an accuracy measurement.
globalThis.fetch=()=>assert.fail('network forbidden in isolated batch');
const mode=process.argv[2];assert(['before','after'].includes(mode));const dir='gift-scope-batch-'+mode;await fs.cp('stress-fixture/objects',dir,{recursive:true});
const disk=new StressFileTransport(dir),sha=b=>createHash('sha256').update(b).digest('hex');
const client={destroy(){},async send(command){const i=command.input,key=i.Key.replace(/^i015-trial\/hourly-live-v1\//,'');
 if(command.constructor.name==='GetObjectCommand'){const o=await disk.get(key);if(!o){const e=Error('missing');e.name='NoSuchKey';throw e;}return{ETag:o.etag,ContentLength:o.bytes.length,Body:Readable.from([o.bytes])};}
 assert.equal(command.constructor.name,'PutObjectCommand');
 const result=await disk.putIf(key,Buffer.from(i.Body),i.IfNoneMatch?{absent:true}:{etag:i.IfMatch});return{ETag:result.etag};
}};
const t=new R2Transport({endpoint:'https://'+'a'.repeat(32)+'.r2.cloudflarestorage.com',bucket:'market-pilot-state-trial',prefix:'i015-trial/hourly-live-v1',accessKeyId:'isolated',secretAccessKey:'isolated'},{client,maxRequests:4999,maxUploadBytes:500*1024*1024});
t.setFinalizationReserve({requests:256,uploadBytes:8*1024*1024});
const Store=mode==='after'?(await import('./app/gifts/snapshot-store.mjs')).GiftSnapshotStore:ObjectSnapshotStore;const store=new Store(t,{compressSnapshots:true,cacheSnapshots:true,reuseBlobs:true,maxBlobCacheBytes:16*1024*1024,maxConflictRetries:12,serializeCommits:true});
store.readGiftMetadata=createGiftStateView(t);
const now=Date.parse('2026-12-20T10:00:00Z'),owner='isolated-gift-batch',ids=Array.from({length:20},(_,i)=>String(9992000000+i)),base=JSON.parse(await fs.readFile('app/8591禮包樣本/2420530760.json','utf8'));
await store.transact(d=>{d.metadata.gifts={version:1,rows:{},receipts:{held:{status:'unknown',messageId:'111111111111111111'}},runs:{},detailRequests:{held:{id:'9992999999',status:'unknown',at:new Date(now).toISOString()}},lease:{runId:owner,expiresAt:new Date(now+3600000).toISOString()}};});
let providerReplays=0,deliveries=0,reservations=0;
const capture=(url)=>{const id=url.split('/').at(-1),html=Buffer.from(`<html><h1>${base.h1}</h1><p>synthetic capacity fixture ${id}</p></html>`),hash=sha(html);
 return{...structuredClone(base),kind:'detail',requestedUrl:url,actualUrl:url,observedAt:new Date(now).toISOString(),status:'readable',httpStatus:200,text:base.text.replace(/2026-\d{2}-\d{2}/g,'2026-12-20'),images:[],collectionMethod:'scrapling_public_saved_html',sourceHtmlBase64:html.toString('base64'),sourceIdentity:{sourceReferenceId:id,htmlSha256:hash,actualUrl:url},scraplingEvidence:{finalUrl:url,httpStatus:200,originStatus:200,pathVerified:true,fetchMode:'static',providerVersion:'0.5.4',mainProductGalleryVerified:true,htmlSha256:hash,htmlBytes:html.length,productHasNoImages:true}};
};
const reader=createFreeGiftReader({store,runId:owner,clock:()=>now,read:async url=>{providerReplays++;return capture(url);}});
const gifts={read:()=>store.readGiftMetadata(),transact:fn=>store.transact(d=>{assert.equal(d.metadata.gifts.lease.runId,owner);return fn(d.metadata.gifts);})};
const params={store:gifts,runId:owner,now,clock:()=>now,maxDetails:20,destination:{verified:true,channelId:'222222222222222222',guildId:'333333333333333333'},reserveDetail:async id=>{await store.transact(d=>reserve(d,'details',id,{now,runId:owner}));reservations++;return true;},adapter:{list:async()=>({status:'readable',ids}),readCached:url=>reader.readCached(url),detail:url=>reader.read(url),deliver:async()=>({messageId:String(444444444444444440n+BigInt(++deliveries)),channelId:'222222222222222222'})}};
const start=performance.now(),first=await runGifts(params);assert.equal(first.status,'completed');assert.equal(first.sent.length,20);assert.equal(first.review.length,0);assert.equal(providerReplays,20);assert.equal(reservations,20);
// A fresh reader must restore all saved receipts/captures, not call the provider
// or create a second card after a process continuation.
const resumed=createFreeGiftReader({store,runId:owner,clock:()=>now,read:async()=>assert.fail('cached continuation requested source')});
for(const id of ids)assert(await resumed.readCached('https://www.8591.com.tw/v3/mall/detail/'+id));
const again=await runGifts({...params,adapter:{...params.adapter,readCached:url=>resumed.readCached(url),detail:async()=>assert.fail('duplicate detail')}});assert.equal(again.sent.length,0);assert.equal(again.updated.length,0);assert.equal(deliveries,20);assert.equal(reservations,20);
const final=await store.readGiftMetadata();assert.equal(final.receipts.held.status,'unknown');assert.equal(final.detailRequests.held.status,'unknown');assert.equal(Object.values(final.detailRequests).filter(x=>x.status==='received').length,20);
const finalGiftHash=sha(Buffer.from(JSON.stringify(final)));await t.withFinalization(()=>store.transact(d=>{d.metadata.gifts.lease=null;}));
const restored=await new ObjectSnapshotStore(t,{compressSnapshots:true}).read();assert.equal(restored.data.metadata.gifts.lease,null);assert.equal(Object.values(restored.data.metadata.gifts.receipts).filter(r=>r.status==='sent').length,20);assert(t.usage.requests<4999);assert(process.resourceUsage().maxRSS<3*1024*1024);
const report={status:'gift_scoped_full_state_batch_verified',mode,finalGiftHash,scopedStorage:store.giftWriteStats??null,items:20,simulatedProviderReplies:providerReplays,simulatedDeliveries:deliveries,continuationDuplicateDeliveries:0,reservations,usage:t.usage,limitRequests:4999,finalizationReserveRequests:256,elapsedSeconds:(performance.now()-start)/1000,maxRssKiB:process.resourceUsage().maxRSS,view:store.readGiftMetadata.stats,sourceCalls:0,paidRequests:0,aiCalls:0,discordCalls:0,productionWrites:0};
await fs.mkdir('probe-private',{recursive:true});await fs.writeFile('probe-private/gift-scope-'+mode+'.private.json',JSON.stringify(report));console.log(JSON.stringify(report));t.close();
