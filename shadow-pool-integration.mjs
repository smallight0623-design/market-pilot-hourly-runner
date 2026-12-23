import fs from 'node:fs/promises';
import path from 'node:path';
import assert from 'node:assert/strict';
import {gunzipSync} from 'node:zlib';
import {R2Transport} from './app/cloud-state/r2-transport.mjs';
import {ObjectSnapshotStore} from './app/cloud-state/object-store.mjs';
import {digest} from './app/cloud-state/storage.mjs';
import {operational} from './app/hourly/policy.mjs';
import {remoteCandidateEligible,runRemoteRecognitionBatch} from './app/hourly/remote-recognition-pool.mjs';
import {readRecognitionCheckpoint,validateCheckpointImages} from './app/hourly/recognition-checkpoint.mjs';
import {recognitionCheckpointContext} from './app/hourly/recognition-input.mjs';
import {loadWorkerConfig} from './app/cloud-state/worker-config.mjs';
import {baseVersion,publishVersion,readVersion} from './app/configuration/versions.mjs';
import {applyRunConfig} from './app/configuration/runner-config.mjs';
import {installCatalogBank} from './app/catalog/runtime.mjs';
import {fixedAssetContext} from './app/recognition/fixed-proof.mjs';
import {controlGate} from './app/monitor-control.mjs';

const e=process.env,runId=e.GITHUB_RUN_ID,plan=JSON.parse(await fs.readFile('pool-integration-plan.json','utf8'));
assert.equal(e.GITHUB_REF,'refs/heads/test/dec23-pool-integration');assert(/^\d+$/.test(runId));assert.equal(e.APPROVED_PACKAGE_SHA,plan.after);
const prefix='i015-trial/pool-shadow-'+runId;
const makeTransport=(prefix,maxRequests,maxUploadBytes)=>new R2Transport({endpoint:e.R2_ENDPOINT,bucket:'market-pilot-state-trial',prefix,accessKeyId:e.R2_ACCESS_KEY_ID,secretAccessKey:e.R2_SECRET_ACCESS_KEY},{maxRequests,maxUploadBytes});
const live=makeTransport('i015-trial/hourly-live-v1',3000,1),trial=makeTransport(prefix,4500,500*1024*1024),liveStore=new ObjectSnapshotStore(live,{cacheSnapshots:true,maxBlobCacheBytes:32*1024*1024}),store=new ObjectSnapshotStore(trial,{compressSnapshots:true,cacheSnapshots:true,reuseBlobs:true,maxBlobCacheBytes:32*1024*1024});
const readConfig=t=>readVersion({get:(key,max)=>t.getConfig(key,max)}),monitor=controlGate({get:(key,max)=>live.getControl(key,max)},'aov-8591');
const proof={status:'failed',prefix,candidate:plan.after,sourceDetailRequests:0,paidRequests:0,aiCalls:0,discordCalls:0,productionWrites:0};
try{
  assert(await monitor(),'production_monitor_paused');
  const active=await readConfig(live),original=(await liveStore.read()).data,op=operational(original),now=Date.now();assert.equal(op.publisherReleaseHash,active.version.releaseHash);
  const candidates=Object.values(op.candidates),selected=[],seen=new Set(),archives=new Map(),sourceImages=new Map();
  for(const c of candidates.filter(c=>c.prepared&&remoteCandidateEligible(op,c.prepared,now)).sort((a,b)=>a.firstSeenAt.localeCompare(b.firstSeenAt))){if(!c.prepared.capture?.images?.length)continue;selected.push({entry:structuredClone(c.prepared),kind:'ready'});seen.add(c.id);if(selected.length>=20)break;}
  for(const c of candidates.filter(c=>c.status==='published'&&!seen.has(c.id)).sort((a,b)=>Date.parse(b.firstSeenAt)-Date.parse(a.firstSeenAt))){
    if(selected.length>=20)break;
    const record=op.records[c.id];if(!record?.messageId||!record.hourlyImages?.length)continue;
    let prepared=c.prepared;
    if(!prepared&&c.preparedArchive){const ref=c.preparedArchive;if(!archives.has(ref.blobSha256)){const bytes=await liveStore.getBlob(ref.blobSha256,{fresh:true});archives.set(ref.blobSha256,JSON.parse(gunzipSync(bytes,{maxOutputLength:40*1024*1024})));}prepared=archives.get(ref.blobSha256)?.items?.[c.id];if(prepared&&digest(prepared)!==ref.preparedSha256)throw Error('published_archive_checksum');}
    if(!prepared?.capture?.images?.length||now-Date.parse(prepared.capture.observedAt)>86400000)continue;
    const entry=structuredClone(prepared);delete entry.previous;delete entry.cardRequestId;delete entry.requestReason;delete entry.recognitionCheckpoint;delete entry.row.messageId;delete entry.row.discordChannelId;entry.needsAnalysis=true;
    const isolated={candidates:{[c.id]:{status:'ready'}},records:{},outbox:{},cardRequests:{}};if(!remoteCandidateEligible(isolated,entry,now))continue;
    const known=new Map(record.hourlyImages.map(i=>[i.url,i.sha256]));if(!entry.capture.images.every(i=>known.has(i.url)))continue;
    for(const i of entry.capture.images)sourceImages.set(i.url,known.get(i.url));selected.push({entry,kind:'published_replay'});seen.add(c.id);
  }
  proof.ready=selected.filter(c=>c.kind==='ready').length;proof.replay=selected.filter(c=>c.kind==='published_replay').length;proof.products=selected.map(c=>({id:c.entry.row.id,kind:c.kind,images:c.entry.capture.images.length,sourceObservedAt:c.entry.capture.observedAt}));
  assert(selected.length>0,'no_fresh_real_products_for_shadow');
  const lib=active.version.documents.library,feature=lib.catalog?.featureBank;assert(feature);
  await store.initialize();await publishVersion({get:(k,m)=>trial.getConfig(k,m),putIf:(k,b,c)=>trial.putConfig(k,b,c)},baseVersion(active.version.documents,plan.after));
  const runConfig=await applyRunConfig({transport:{get:(k,m)=>trial.getConfig(k,m)},root:path.resolve('app'),releaseHash:plan.after});
  const learned=JSON.parse(await fs.readFile('app/recognition/learned-assets.json','utf8'));
  const keys=[['json',feature.metadataHash],['npz',feature.npzHash]];
  if(learned.baseBankIdentity?.metadataHash&&learned.baseBankIdentity.metadataHash!==feature.metadataHash)keys.push(['json',learned.baseBankIdentity.metadataHash]);
  for(const [ext,hash] of keys){const key='console-catalog-v1/features/'+hash+'.'+ext,bytes=(await live.getCatalog(key,ext==='json'?1024*1024:40*1024*1024))?.bytes;if(bytes){assert.equal(digest(bytes),hash);await trial.putCatalog(key,bytes,{absent:true});}}
  const installed=await installCatalogBank(lib,{get:(k,m)=>trial.getCatalog(k,m)});assert(installed.referenceCount>0);const bank={...feature,referenceCount:installed.referenceCount};
  const config=loadWorkerConfig('gpt-4.1'),context=recognitionCheckpointContext(e,config);assert.equal(context.release,plan.after);
  await store.transact(state=>{const o=operational(state);o.enabled=true;o.publisherReleaseHash=plan.after;o.lease={runId,workRole:'analyze',expiresAt:new Date(Date.now()+40*60000).toISOString()};for(const {entry} of selected)o.candidates[entry.row.id]={id:entry.row.id,status:'ready',prepared:entry};});
  const allow=new Set(selected.flatMap(c=>c.entry.capture.images.map(i=>i.url)));
  const result=await runRemoteRecognitionBatch({store,entries:selected.map(c=>c.entry),runId,context,configHash:runConfig.configHash,bank,fixedAssets:fixedAssetContext(),executionPolicy:plan.executionPolicy,hosts:10,canStart:monitor,current:async()=> (await readConfig(live))?.head.hash===active.head.hash,deadline:Date.now()+35*60000,fetcher:async(url,options)=>{assert(allow.has(url));if(sourceImages.has(url))return new Response(await liveStore.getBlob(sourceImages.get(url),{fresh:true}));return fetch(url,options);},dispatch:async(planHash,p)=>{
    const response=await fetch('https://api.github.com/repos/'+e.GITHUB_REPOSITORY+'/actions/workflows/probe-coordinator-worker-roundtrip.yml/dispatches',{method:'POST',headers:{Authorization:'Bearer '+e.GH_TOKEN,Accept:'application/vnd.github+json','Content-Type':'application/json'},body:JSON.stringify({ref:'test/dec23-pool-integration',inputs:{plan_hash:planHash,release:p.release,matrix:JSON.stringify({host:Array.from({length:p.hosts},(_,i)=>i)}),shadow_parent:runId}}),signal:AbortSignal.timeout(20000)});return response.ok;
  }});
  proof.batch=result;assert(result.assigned>0&&result.checkpointed.length===result.assigned&&result.deferred.length===0,'real_shadow_incomplete');
  const freshStore=new ObjectSnapshotStore(trial),saved=operational((await freshStore.read()).data);assert.deepEqual(saved.records,{});assert.deepEqual(saved.outbox,{});
  for(const id of result.checkpointed){const entry=saved.candidates[id].prepared,checkpoint=await readRecognitionCheckpoint(freshStore,entry,context),originals=[];for(const image of checkpoint.hydrated.images)originals.push({bytes:await freshStore.getBlob(image.sha256,{fresh:true})});validateCheckpointImages(checkpoint,originals,{expectedSkinBank:bank,expectedFixedAssets:fixedAssetContext()});}
  proof.status='real_product_shadow_verified';proof.configDocumentHash=active.version.documentHash;proof.bank=bank;
}catch(error){proof.error=/^[a-z_]+$/.test(error.message)?error.message:'shadow_verification_failed';process.exitCode=1;}
finally{live.close();trial.close();await fs.mkdir('probe-private',{recursive:true});await fs.writeFile('probe-private/shadow-proof.json',JSON.stringify(proof,null,2));console.log(JSON.stringify({...proof,products:undefined}));}
