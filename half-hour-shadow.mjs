import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {R2Transport} from './app/cloud-state/r2-transport.mjs';
import {ObjectSnapshotStore} from './app/cloud-state/object-store.mjs';
import {digest} from './app/cloud-state/storage.mjs';
import {operational} from './app/hourly/policy.mjs';
import {runHourly} from './app/hourly/runner.mjs';
import {cloudDiscord} from './app/hourly/discord.mjs';
import {createCardRenderer,normalizePublicationRow} from './app/hourly/card-renderer.mjs';
import {recoverableDelivery} from './app/hourly/delivery-recovery.mjs';
import {calculationSnapshot} from './app/pricing-calculations.mjs';
import {sourceFor} from './app/market-sources.mjs';
import {baseVersion,publishVersion,readVersion} from './app/configuration/versions.mjs';
import {applyRunConfig} from './app/configuration/runner-config.mjs';
import {installCatalogBank} from './app/catalog/runtime.mjs';
import {loadWorkerConfig} from './app/cloud-state/worker-config.mjs';
import {shadowDiscord} from './pipeline-shadow-discord.mjs';

const e=process.env,plan=JSON.parse(await fs.readFile('half-hour-plan.json','utf8')),id=e.GITHUB_RUN_ID;
assert.equal(e.GITHUB_REF,'refs/heads/test/dec24-half-hour');
assert.equal(e.GITHUB_RUN_ATTEMPT,'1');
assert(/^\d+$/.test(id)&&e.APPROVED_PACKAGE_SHA===plan.after);
const prefix='i015-trial/half-hour-shadow-'+id;
const transport=(prefix,maxUploadBytes)=>new R2Transport({endpoint:e.R2_ENDPOINT,bucket:'market-pilot-state-trial',prefix,accessKeyId:e.R2_ACCESS_KEY_ID,secretAccessKey:e.R2_SECRET_ACCESS_KEY},{maxRequests:4500,maxUploadBytes});
const live=transport('i015-trial/hourly-live-v1',1),shadow=transport(prefix,180*1024*1024);
const useStore=t=>new ObjectSnapshotStore(t,{compressSnapshots:true,cacheSnapshots:true,reuseBlobs:true,maxBlobCacheBytes:32*1024*1024});
const liveStore=useStore(live),store=useStore(shadow),minute=60000,iso=ms=>new Date(ms).toISOString();
const proof={status:'failed',candidate:plan.after,prefix,realDiscordCalls:0,paidCalls:0,productionWrites:0,rounds:[]};
try{
 const active=await readVersion({get:(k,m)=>live.getConfig(k,m)},{expectedReleaseHash:plan.before});
 const original=operational((await liveStore.read()).data);assert.equal(original.publisherReleaseHash,plan.before);
 await store.initialize();
 const ct={get:(k,m)=>shadow.getConfig(k,m),putIf:(k,b,c)=>shadow.putConfig(k,b,c)};
 await publishVersion(ct,baseVersion(active.version.documents,plan.after));
 await applyRunConfig({transport:ct,root:path.resolve('app'),releaseHash:plan.after});
 const library=active.version.documents.library,feature=library.catalog.featureBank;
 const learned=JSON.parse(await fs.readFile('app/recognition/learned-assets.json','utf8'));
 const keys=[['json',feature.metadataHash],['npz',feature.npzHash]];
 if(learned.baseBankIdentity?.metadataHash&&learned.baseBankIdentity.metadataHash!==feature.metadataHash)keys.push(['json',learned.baseBankIdentity.metadataHash]);
 for(const [ext,hash] of keys){
   const key='console-catalog-v1/features/'+hash+'.'+ext;
   const bytes=(await live.getCatalog(key,ext==='json'?1024*1024:40*1024*1024))?.bytes;
   if(bytes){assert.equal(digest(bytes),hash);await shadow.putCatalog(key,bytes,{absent:true});}
 }
 await installCatalogBank(library,{get:(k,m)=>shadow.getCatalog(k,m)});
 const config=loadWorkerConfig('gpt-4.1'),mock=shadowDiscord(),rows=[];
 const candidates=Object.values(original.candidates).filter(c=>c.status==='published'&&c.prepared?.capture).sort((a,b)=>Date.parse(b.firstSeenAt)-Date.parse(a.firstSeenAt));
 for(const candidate of candidates){
   const row=structuredClone(original.records[candidate.id]);
   if(!row?.messageId||!row.analysis||!row.hourlyImages?.length||sourceFor(row)?.output!=='discord')continue;
   if(Date.now()-Date.parse(candidate.prepared.capture.observedAt)>22*60*minute)continue;
   const expected=calculationSnapshot(row,config.pricing).result;
   for(const key of ['messageId','discordChannelId','discordRouteId','discordGuildId','discordSenderKind','discordApplicationId','display','delivery','publishedHash','mediaAttachments'])delete row[key];
   if(digest(calculationSnapshot(normalizePublicationRow(structuredClone(row),config),config.pricing).result)!==digest(expected))continue;
   for(const image of row.hourlyImages){
     const bytes=await liveStore.getBlob(image.sha256,{fresh:true});assert.equal(digest(bytes),image.sha256);await store.putBlob(bytes);
   }
   rows.push({row,candidate,expected});
   if(rows.length===4)break;
 }
 assert.equal(rows.length,4,'half_hour_real_products_unavailable');
 proof.configDocumentHash=active.version.documentHash;
 const base=Math.ceil(Date.now()/(30*minute))*30*minute;
 const ready=(op,item)=>{
   const {row,candidate}=item;
   op.candidates[row.id]={id:row.id,status:'ready',firstSeenAt:candidate.firstSeenAt,prepared:{
     row:structuredClone(row),capture:{observedAt:candidate.prepared.capture.observedAt},publishedAt:candidate.prepared.publishedAt,needsAnalysis:false
   }};
 };
 await store.transact(state=>{const op=operational(state);op.enabled=true;op.publisherReleaseHash=plan.after;});
 for(let index=0;index<2;index++){
   const slot=base+index*30*minute,runId='shadow-'+id+'-'+index,scheduledFor=iso(slot),started=Date.now();
   const clock=()=>slot+(Date.now()-started);
   const [first,late]=rows.slice(index*2,index*2+2);
   await store.transact(state=>{
     const op=operational(state);op.collectionRuns??={};op.collectionRuns[scheduledFor]={status:'started'};
     ready(op,first);
   });
   const discord=cloudDiscord({store,env:mock.env,config,runId,fetcher:mock.fetcher});
   const render=createCardRenderer({store,env:mock.env,config,runId,discord});
   let collectorFinished=false;
   const report=await runHourly({store,runId,clock,scheduledFor,leaseMs:28*minute,maxRunMs:21*minute,
     analysisCadence:30,workRole:'analyze',workload:'new',discoveryFirst:true,personalSaveMode:true,pollForWork:true,
     adapter:{analysisTimeoutMs:config.requestTimeoutMs,analysisConcurrency:2,parallelNewCards:true,render,deliver:discord.deliver,reconcileDelivery:discord.reconcileDelivery},
     wait:async ms=>{
       assert(!collectorFinished,'unexpected_wait_after_collection');
       await new Promise(resolve=>setTimeout(resolve,Math.min(ms,100)));
       await store.transact(state=>{
         const op=operational(state);ready(op,late);
         op.collectionRuns[scheduledFor]={status:'completed',finalization:{status:'confirmed'}};
       });
       collectorFinished=true;
     }
   });
   const elapsedMs=Date.now()-started;
   assert(elapsedMs<25*minute&&report.status==='completed'&&report.queueClosed==='collection_finalized');
   assert.deepEqual(report.newCards,[first.row.id,late.row.id]);assert.equal(report.sourceErrors.length,0);
   assert.equal(operational((await store.read()).data).lease,null);
   proof.rounds.push({scheduledFor,elapsedMs,queueClosed:report.queueClosed,cards:report.newCards.length});
 }
 const saved=operational((await store.read()).data);
 const intents=Object.values(saved.outbox);
 assert.equal(intents.length,4);assert.equal(new Set(intents.map(entry=>entry.receipt.messageId)).size,4);
 for(const {row,expected} of rows){
   const [entry,...duplicates]=intents.filter(intent=>intent.id===row.id);assert.equal(duplicates.length,0);
   assert(entry.status==='confirmed'&&!recoverableDelivery(entry));
   const actual=JSON.parse(await store.getBlob(entry.afterEvidenceHash,{fresh:true}));
   assert.equal(actual.id,entry.receipt.messageId);assert.equal(actual.embeds[0].url,row.sourceUrl);
   assert.equal(digest(calculationSnapshot(saved.records[row.id],config.pricing).result),digest(expected));
 }
 proof.status='half_hour_shadow_verified';proof.uniqueCards=intents.length;proof.realProducts=rows.map(item=>item.row.id);
}catch(error){
 proof.error=/^[a-z_]+$/.test(error.message)?error.message:'half_hour_shadow_failed';
 console.log(JSON.stringify({code:proof.error,stage:'half_hour_shadow',assertion:error.code??null}));
 process.exitCode=1;
}finally{
 live.close();shadow.close();
 await fs.mkdir('probe-private',{recursive:true});
 await fs.writeFile('probe-private/half-hour-shadow-proof.json',JSON.stringify(proof,null,2));
 console.log(JSON.stringify({...proof,realProducts:undefined}));
}
