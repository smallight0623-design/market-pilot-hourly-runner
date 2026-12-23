import fs from 'node:fs/promises';
import path from 'node:path';
import assert from 'node:assert/strict';
import {R2Transport} from './app/cloud-state/r2-transport.mjs';
import {ObjectSnapshotStore} from './app/cloud-state/object-store.mjs';
import {digest} from './app/cloud-state/storage.mjs';
import {operational,inNewListingWindow} from './app/hourly/policy.mjs';
import {loadWorkerConfig} from './app/cloud-state/worker-config.mjs';
import {baseVersion,publishVersion,readVersion} from './app/configuration/versions.mjs';
import {applyRunConfig} from './app/configuration/runner-config.mjs';
import {installCatalogBank} from './app/catalog/runtime.mjs';
import {controlGate} from './app/monitor-control.mjs';
import {sourceFor,sources} from './app/market-sources.mjs';
import {calculationSnapshot} from './app/pricing-calculations.mjs';
import {normalizePublicationRow} from './app/hourly/card-renderer.mjs';
import {dispatchRemotePublications} from './app/hourly/remote-publication-pool.mjs';
import {collectRemoteListHeads} from './app/hourly/remote-list-pool.mjs';
import {collectRemoteDetails} from './app/hourly/remote-detail-pool.mjs';
import {shadowDiscord} from './pipeline-shadow-discord.mjs';

const e=process.env,runId=e.GITHUB_RUN_ID,plan=JSON.parse(await fs.readFile('pipeline-plan.json','utf8'));
assert.equal(e.GITHUB_REF,'refs/heads/test/dec24-pipeline');assert(/^\d+$/.test(runId));assert.equal(e.APPROVED_PACKAGE_SHA,plan.after);
const prefix='i015-trial/pipeline-shadow-'+runId;
const makeTransport=(prefix,maxRequests,maxUploadBytes)=>new R2Transport({endpoint:e.R2_ENDPOINT,bucket:'market-pilot-state-trial',prefix,accessKeyId:e.R2_ACCESS_KEY_ID,secretAccessKey:e.R2_SECRET_ACCESS_KEY},{maxRequests,maxUploadBytes});
const live=makeTransport('i015-trial/hourly-live-v1',3000,1),trial=makeTransport(prefix,4500,500*1024*1024);
const liveStore=new ObjectSnapshotStore(live,{cacheSnapshots:true,maxBlobCacheBytes:32*1024*1024}),store=new ObjectSnapshotStore(trial,{compressSnapshots:true,cacheSnapshots:true,reuseBlobs:true,maxBlobCacheBytes:32*1024*1024});
const readConfig=t=>readVersion({get:(key,max)=>t.getConfig(key,max)}),monitor=controlGate({get:(key,max)=>live.getControl(key,max)},'aov-8591');
const proof={status:'failed',prefix,candidate:plan.after,productionWrites:0,realDiscordCalls:0,paidCalls:0};
const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));
function peak(rows){let active=0,maximum=0;for(const item of rows.flatMap(row=>[{at:row.startedAt,delta:1},{at:row.finishedAt,delta:-1}]).sort((a,b)=>a.at-b.at||a.delta-b.delta)){active+=item.delta;maximum=Math.max(maximum,active);}return maximum;}
async function dispatch(stage,planHash,p){
  const count=stage==='publication'?p.hosts:p.tasks.length;
  const response=await fetch('https://api.github.com/repos/'+e.GITHUB_REPOSITORY+'/actions/workflows/probe-coordinator-worker-roundtrip.yml/dispatches',{
    method:'POST',headers:{Authorization:'Bearer '+e.GH_TOKEN,Accept:'application/vnd.github+json','Content-Type':'application/json'},
    body:JSON.stringify({ref:'test/dec24-pipeline',inputs:{stage,plan_hash:planHash,release:p.release,shadow_parent:runId,matrix:JSON.stringify({host:Array.from({length:count},(_,i)=>i)})}}),signal:AbortSignal.timeout(20000)});
  return response.ok;
}
try{
  assert(await monitor());
  const active=await readConfig(live),original=operational((await liveStore.read()).data),now=Date.now();
  assert.equal(original.publisherReleaseHash,plan.before);assert.equal(active.version.releaseHash,plan.before);
  await store.initialize();
  await publishVersion({get:(k,m)=>trial.getConfig(k,m),putIf:(k,b,c)=>trial.putConfig(k,b,c)},baseVersion(active.version.documents,plan.after));
  const runConfig=await applyRunConfig({transport:{get:(k,m)=>trial.getConfig(k,m)},root:path.resolve('app'),releaseHash:plan.after});
  const lib=active.version.documents.library,feature=lib.catalog.featureBank;
  const learned=JSON.parse(await fs.readFile('app/recognition/learned-assets.json','utf8'));
  const keys=[['json',feature.metadataHash],['npz',feature.npzHash]];
  if(learned.baseBankIdentity?.metadataHash&&learned.baseBankIdentity.metadataHash!==feature.metadataHash)keys.push(['json',learned.baseBankIdentity.metadataHash]);
  for(const [ext,hash] of keys){
    const key='console-catalog-v1/features/'+hash+'.'+ext,bytes=(await live.getCatalog(key,ext==='json'?1024*1024:40*1024*1024))?.bytes;
    if(bytes){assert.equal(digest(bytes),hash);await trial.putCatalog(key,bytes,{absent:true});}
  }
  await installCatalogBank(lib,{get:(k,m)=>trial.getCatalog(k,m)});
  const config=loadWorkerConfig('gpt-4.1'),mock=shadowDiscord(),rows=[];
  const candidates=Object.values(original.candidates).filter(c=>c.status==='published'&&c.prepared&&inNewListingWindow(c.prepared.publishedAt,now)).sort((a,b)=>Date.parse(b.firstSeenAt)-Date.parse(a.firstSeenAt));
  for(const candidate of candidates){
    const record=original.records[candidate.id];
    if(!record?.messageId||!record.analysis||!record.hourlyImages?.length||sourceFor(record)?.output!=='discord')continue;
    const row=structuredClone(record);
    for(const key of ['messageId','discordChannelId','discordRouteId','discordGuildId','discordSenderKind','discordApplicationId','display','delivery','publishedHash','mediaAttachments'])delete row[key];
    const expected=calculationSnapshot(record,config.pricing).result,actual=calculationSnapshot(normalizePublicationRow(structuredClone(row),config),config.pricing).result;
    if(digest(expected)!==digest(actual))continue;
    for(const image of row.hourlyImages){const bytes=await liveStore.getBlob(image.sha256,{fresh:true});assert.equal(digest(bytes),image.sha256);await store.putBlob(bytes);}
    rows.push({row,publishedAt:candidate.prepared.publishedAt});
    if(rows.length===10)break;
  }
  assert(rows.length>=2,'real_saved_products_unavailable');
  proof.realProducts=rows.map(({row})=>({id:row.id,images:row.hourlyImages.length}));
  proof.configDocumentHash=active.version.documentHash;
  await store.transact(state=>{
    const op=operational(state);op.enabled=true;op.publisherReleaseHash=plan.after;
    op.lease={runId,workRole:'analyze',expiresAt:new Date(Date.now()+40*60000).toISOString()};
    for(const {row,publishedAt} of rows)op.candidates[row.id]={id:row.id,status:'ready',prepared:{row,publishedAt,needsAnalysis:false}};
  });
  const current=async()=>await monitor()&&(await readConfig(live)).head.hash===active.head.hash;
  const begin=Date.now();
  const published=await dispatchRemotePublications({store,runId,release:plan.after,configHash:runConfig.configHash,rows:rows.map(r=>r.row),config,env:mock.env,hosts:10,
    deadline:Date.now()+20*60000,canStart:current,current,dispatch:(hash,p)=>dispatch('publication',hash,p)});
  const completed=[...published.values()].filter(row=>row.row);
  proof.publication={elapsedMs:Date.now()-begin,assigned:published.size,confirmed:completed.length,peakHosts:peak(completed.map(r=>r.timing))};
  assert.equal(completed.length,rows.length,'shadow_publication_incomplete');assert(proof.publication.peakHosts>=2);
  const saved=operational((await store.read()).data);
  for(const {row} of rows){
    assert(saved.records[row.id]?.messageId);
    assert.equal(Object.values(saved.outbox).filter(intent=>intent.id===row.id&&intent.status==='confirmed').length,1);
  }
  assert.equal(new Set(completed.map(result=>result.messageId)).size,rows.length);
  // Real source test is bounded and starts only after the normal collector
  // has finished its current lease. No production source state is changed.
  const idleUntil=Date.now()+12*60000;
  while(Date.now()<idleUntil){
    const state=operational((await liveStore.read()).data);
    if(!state.collectionLease)break;
    await sleep(30000);
  }
  assert(!operational((await liveStore.read()).data).collectionLease,'normal_collector_still_active');
  const collectRunId='collect-'+runId;
  await store.transact(state=>{operational(state).collectionLease={runId:collectRunId,workRole:'collect',expiresAt:new Date(Date.now()+20*60000).toISOString()};});
  const listStart=Date.now(),lists=await collectRemoteListHeads({store,runId:collectRunId,release:plan.after,configHash:runConfig.configHash,heads:sources,
    deadline:Date.now()+8*60000,canStart:current,current,dispatch:(hash,p)=>dispatch('list',hash,p)});
  const listResults=[...lists.values()].filter(result=>result.receipt);
  proof.list={elapsedMs:Date.now()-listStart,assigned:lists.size,receipts:listResults.length,readable:listResults.filter(result=>result.capture.status==='readable').length,peakHosts:peak(listResults.map(result=>result.receipt))};
  const detailStart=Date.now(),details=await collectRemoteDetails({store,runId:collectRunId,release:plan.after,configHash:runConfig.configHash,
    urls:rows.slice(0,4).map(({row})=>row.sourceUrl),deadline:Date.now()+8*60000,canStart:current,current,dispatch:(hash,p)=>dispatch('detail',hash,p)});
  const detailResults=[...details.values()].filter(result=>result.receipt);
  proof.detail={elapsedMs:Date.now()-detailStart,assigned:details.size,receipts:detailResults.length,readable:detailResults.filter(result=>result.capture).length,errors:detailResults.filter(result=>result.error).map(result=>result.error),peakHosts:peak(detailResults.map(result=>result.receipt))};
  assert.equal(proof.list.receipts,proof.list.assigned,'shadow_list_receipts_missing');assert(proof.list.readable>=2&&proof.list.peakHosts>=2,'shadow_list_source_incomplete');
  assert.equal(proof.detail.receipts,proof.detail.assigned,'shadow_detail_receipts_missing');assert(proof.detail.readable>=2,'shadow_detail_source_incomplete');
  proof.status='distributed_pipeline_shadow_verified';
}catch(error){
  proof.error=/^[a-z_]+$/.test(error.message)?error.message:'shadow_pipeline_failed';process.exitCode=1;
}finally{
  live.close();trial.close();await fs.mkdir('probe-private',{recursive:true});await fs.writeFile('probe-private/pipeline-shadow-proof.json',JSON.stringify(proof,null,2));
  console.log(JSON.stringify({...proof,realProducts:undefined}));
}
