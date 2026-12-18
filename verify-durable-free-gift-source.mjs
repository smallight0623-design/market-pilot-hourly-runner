import fs from 'node:fs/promises';import assert from 'node:assert/strict';import {createHash} from 'node:crypto';
import {chromium} from './app/cloud-trial/node_modules/playwright/index.mjs';
import {readPublicPage} from './app/cloud-trial/stage1.mjs';
import {readScraplingDetail} from './app/scrapling/provider.mjs';
import {createFreeGiftReader} from './app/gifts/free-reader.mjs';
import {ObjectSnapshotStore} from './app/cloud-state/object-store.mjs';
import {parseGift} from './app/gifts/core.mjs';
assert.equal(process.env.PAID_8591_ENABLED,'false');await fs.mkdir('probe-private',{recursive:true});
const objects=new Map();let sequence=0,nativeCalls=0;
const transport={async get(k){const o=objects.get(k);return o?{bytes:Buffer.from(o.bytes),etag:o.etag}:null;},async putIf(k,bytes,c){const old=objects.get(k);if(c?.absent&&old||c?.etag&&old?.etag!==c.etag)throw Object.assign(Error('precondition_failed'),{code:'precondition_failed'});const etag=String(++sequence);objects.set(k,{bytes:Buffer.from(bytes),etag});return {etag};},async getCommitGate(){return this.get('storage-write-gate-v1/current.json');},async putCommitGate(b,c){return this.putIf('storage-write-gate-v1/current.json',b,c);},async withFinalization(fn){return fn();}};
const store=new ObjectSnapshotStore(transport,{compressSnapshots:true,cacheSnapshots:true,reuseBlobs:true,serializeCommits:true});await store.initialize();
await store.transact(d=>{d.metadata.gifts={version:1,rows:{},receipts:{},runs:{},lease:{runId:'gifts-isolated-probe',expiresAt:new Date(Date.now()+15*60000).toISOString()}};});
const before=JSON.stringify((await store.read()).data.metadata.hourly),reader=createFreeGiftReader({store,runId:'gifts-isolated-probe',read:async(...args)=>{nativeCalls++;return readScraplingDetail(...args);}});
const browser=await chromium.launch({channel:'chrome',headless:true,timeout:30000}),context=await browser.newContext(),page=await context.newPage();let report;
try{
 const url='https://www.8591.com.tw/v3/mall/list/21738?searchGame=21738&searchType=10&post_time_sort=1';
 const list=await readPublicPage(page,url,'list',async()=>{},()=>new Date().toISOString(),{maxListScrolls:24,retryTransientList:true,browserVersion:browser.version(),retryPageFactory:()=>context.newPage()});assert.equal(list.status,'readable');assert(list.listings?.length);await fs.writeFile('probe-private/gift-list.private.json',JSON.stringify(list));
 const item=list.listings[0],capture=await reader.read(item.sourceUrl);assert.equal(capture.status,'readable',capture.scraplingDiagnostic);assert.equal(capture.sourceIdentity.sourceReferenceId,item.id);assert.equal(createHash('sha256').update(await store.getBlob(capture.scraplingEvidence.htmlEvidenceHash,{fresh:true})).digest('hex'),capture.scraplingEvidence.htmlSha256);await fs.writeFile('probe-private/gift-detail.private.json',JSON.stringify(capture));const gift=parseGift(capture);assert.equal(gift.id,item.id);
const cached=await reader.readCached(item.sourceUrl);assert.deepEqual(cached,capture);assert.deepEqual(await reader.read(item.sourceUrl),capture);assert.equal(nativeCalls,1);
const after=(await store.read()).data;assert.equal(JSON.stringify(after.metadata.hourly),before);assert.equal(Object.keys(after.metadata.gifts.receipts).length,0);assert.equal(Object.keys(after.metadata.gifts.rows).length,0);
const intents=Object.values(after.metadata.gifts.detailRequests);assert.equal(intents.length,1);assert.equal(intents[0].status,'received');assert.equal(intents[0].paid,false);
await fs.writeFile('probe-private/gift-source.private.html',await store.getBlob(capture.scraplingEvidence.htmlEvidenceHash,{fresh:true}));
report={status:'durable_free_gift_source_verified',id:gift.id,price:gift.pagePriceTwd,classification:gift.classification,images:capture.images.length,listItems:list.listings.length,nativeSourceCalls:nativeCalls,cacheHitWithoutNewGet:true,persistedIntentVerified:true,sourceSha256:capture.scraplingEvidence.htmlSha256,accountStatePreserved:true,paidRequests:0,aiCalls:0,discordCalls:0,productionWrites:0};
}catch(error){report={status:'free_gift_source_requires_review',code:/^(?:gift_|scrapling_)[a-z0-9_]+$/.test(error.message??'')?error.message:'gift_probe_contract',paidRequests:0,aiCalls:0,discordCalls:0,productionWrites:0};process.exitCode=1;}
finally{await context.close();await browser.close();}
await fs.writeFile('probe-private/soak.private.json',JSON.stringify(report));console.log(JSON.stringify(report));
