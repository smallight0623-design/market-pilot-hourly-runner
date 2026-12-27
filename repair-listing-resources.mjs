import fs from 'node:fs/promises';
import assert from 'node:assert/strict';
import {digest} from './app/cloud-state/storage.mjs';
import {R2Transport} from './app/cloud-state/r2-transport.mjs';
import {ObjectSnapshotStore} from './app/cloud-state/object-store.mjs';
import {readVersion} from './app/configuration/versions.mjs';
import {applyRunConfig} from './app/configuration/runner-config.mjs';
import {assertCorrected,assertQuiescent,repairAction} from './fixed-card-repair-policy.mjs';

const env=process.env,plan=JSON.parse(await fs.readFile('listing-resources-plan.json'));
const proof=JSON.parse(await fs.readFile('qualification/listing-resources-originals.json'));
assert.equal(env.GITHUB_REPOSITORY,'smallight0623-design/market-pilot-hourly-runner');
assert.equal(env.GITHUB_REF,'refs/heads/main');
assert.equal(env.APPROVED_PACKAGE_SHA,plan.after);
assert.equal(digest(await fs.readFile('hourly-package.zip')),plan.after);
assert.equal(proof.release,plan.after);
assert(proof.titleVerified);

async function github(path){
 const res=await fetch('https://api.github.com/repos/'+env.GITHUB_REPOSITORY+path,{headers:{Authorization:'Bearer '+env.GITHUB_TOKEN,'User-Agent':'listing-resource-repair'},redirect:'error',signal:AbortSignal.timeout(15000)});
 assert(res.ok,'github_read_failed');return res.json();
}
const qualification=await github('/actions/runs/'+env.QUALIFICATION_RUN);
assert.equal(qualification.path,'.github/workflows/listing-resources-qualify.yml');
assert.equal(qualification.conclusion,'success');
assert.equal((await github('/actions/workflows/hourly-push.yml')).state,'disabled_manually');
for(const w of ['hourly-push.yml','facebook-resume.yml'])assert((await github('/actions/workflows/'+w+'/runs?per_page=50')).workflow_runs.every(r=>r.status==='completed'),'active_run');

const t=new R2Transport({endpoint:env.R2_ENDPOINT,bucket:'market-pilot-state-trial',prefix:'i015-trial/hourly-live-v1',accessKeyId:env.R2_ACCESS_KEY_ID,secretAccessKey:env.R2_SECRET_ACCESS_KEY},{maxRequests:2400,maxUploadBytes:180*1024*1024});
const store=new ObjectSnapshotStore(t,{compressSnapshots:true,cacheSnapshots:true,reuseOwnedSegments:true,maxBlobCacheBytes:16*1024*1024});
const cs={get:(k,m)=>t.getConfig(k,m),putIf:(k,b,c)=>t.putConfig(k,b,c)};
const receipts=[];
try {
 const config=await readVersion(cs,{expectedReleaseHash:plan.after}),docHash=config.version.documentHash;
 const library=config.version.documents.library;
 assert.equal(library.catalog.featureBank.metadataHash,proof.bankMetadataHash);
 assert.equal(library.catalog.featureBank.npzHash,proof.bankNpzHash);
 await applyRunConfig({transport:cs,root:'./app',releaseHash:plan.after});
 const {validateAdoptedReport}=await import('./app/recognition/runtime.mjs');
 const {adoptedPatternReport}=await import('./app/recognition/authority.mjs');
 const {fixedAssetContext}=await import('./app/recognition/fixed-proof.mjs');
 const {applyPatternSkinAuthority}=await import('./app/cloud-state/pattern-authority.mjs');
 const {mergePossibleResources}=await import('./app/resource-library/possible-resources.mjs');
 const {bindingClass}=await import('./app/pricing-inventory.mjs');
 const {loadPricing}=await import('./app/pricing-model.mjs');
 const {compactCard}=await import('./app/discord-card.mjs');
 const {publishPublicAsk}=await import('./app/public-ask.mjs');
 const {loadDeliveryRoutes}=await import('./app/discord-routing/runtime.mjs');
 const {deliverySource,validateTarget}=await import('./app/market-sources.mjs');
 const {webhookUrl}=await import('./app/discord-watch.mjs');
 const {correctionPayload,verifyIdentity,messageView}=await import('./app/recheck/discord.mjs');
 await loadDeliveryRoutes({get:(k,m)=>t.getDiscord(k,m)},env);
 const expected={'2421290257':'筱清 蜜莉姆·拿渥','2421292950':'亥犽 怪盜基德','2421287336':'亥犽 次元突破','2421290176':'勇 江戶川柯南'};
 const fromImage=new Set(['2421290257','2421290176']);
 const put=async value=>(await store.putBlob(Buffer.from(JSON.stringify(value)))).hash;
 const get=async hash=>JSON.parse(await store.getBlob(hash,{fresh:true}));
 const request=async(url,init={})=>{
  const res=await fetch(url,{...init,redirect:'error',signal:AbortSignal.timeout(14000)});
  if(res.status===404)return null;
  assert(res.ok,'discord_http_'+res.status);return res.json();
 };
 const verifyConfig=async()=>assert.equal((await readVersion(cs,{expectedReleaseHash:plan.after})).version.documentHash,docHash);
 for(const sample of plan.samples){
  const {id}=sample;
  try{
   const initial=await store.read();assertQuiescent(initial.data,plan.after);
   const op=initial.data.metadata.hourly,old=op.records[id];
   if(!old||old.display?.removedAt||old.lifecycle?.deletedAt){receipts.push({id,status:'original_card_inactive'});continue;}
   assert.equal(old.contentHash,sample.contentHash);
   assert.equal(old.messageId,sample.messageId);
   assert.equal(old.discordChannelId,sample.channelId);
   assert.deepEqual(old.hourlyImages.map(i=>i.sha256),[sample.imageSha]);
   const source=new URL(old.sourceUrl);
   assert.equal(source.origin,'https://www.8591.com.tw');
   assert.equal(source.pathname,'/v3/mall/detail/'+id);
   const listing=await fetch(source,{redirect:'manual',signal:AbortSignal.timeout(10000)});
   const html=await listing.text();
   if(listing.status!==200||!html.match(/<title[^>]*>[^<]+/i)?.[0].includes('8591')||!html.includes(id)){
    receipts.push({id,status:'listing_unavailable',httpStatus:listing.status});continue;
   }
   const route=deliverySource(old);
   assert.equal(route.channelId,old.discordChannelId);
   const base=webhookUrl(env[route.webhookEnv+(old.discordSenderKind==='application'?'_APPLICATION':'')]);
   const target=validateTarget(route,await request(base));
   if(old.discordSenderKind==='application')assert.equal(target.application_id,old.discordApplicationId);
   const url=new URL(base.href+'/messages/'+old.messageId);
   url.searchParams.set('with_components','true');
   const observed=await request(url);
   if(!observed){receipts.push({id,status:'original_message_missing'});continue;}
   verifyIdentity(old,observed,target);
   const originalSends=Object.values(op.outbox??{}).filter(a=>a.id===id&&a.status==='confirmed');
   assert.equal(originalSends.length,1,'original_send_count');
   const prior=op.fixedReferenceRepairs?.[id];
   let row,card,original,payload,intent=prior;
   if(intent){
    assert.equal(intent.release,plan.after);
    row=await get(intent.rowHash);card=await get(intent.cardHash);original=await get(intent.beforeHash);payload=await get(intent.payloadHash);
   }else{
    row=structuredClone(old);
    const evidence=proof.results[id];
    assert.equal(evidence.imageSha,sample.imageSha);
    if(fromImage.has(id)){
     const checkpoint=await get(sample.checkpoint),adopted=structuredClone(checkpoint.adopted),image=adopted.images[0];
     assert.equal(image.sourceSha256,sample.imageSha);
     const hits=evidence.matches.filter(m=>m.name===expected[id]&&m.route==='anchored_row');
     assert.equal(hits.length,1);
     const images=[{bytes:await store.getBlob(sample.imageSha,{fresh:true})}];
     image.skins.matches.push(...hits.filter(m=>!image.skins.matches.some(previous=>previous.libraryId===m.libraryId)));
     validateAdoptedReport(adopted,images,adopted.skinBankIdentity,fixedAssetContext());
     row.analysis=applyPatternSkinAuthority(row.analysis,row,library,{report:adoptedPatternReport(adopted,library),textReport:row.analysis.cellTextEvidence,sourceImages:row.hourlyImages});
    }
    row.analysis=mergePossibleResources(row.analysis,row,library,{separateSellerResources:true});
    const section=id==='2421290176'?'possibleResources':'featuredResources';
    assert(row.analysis.cardView[section].includes(expected[id]),'resource_not_in_expected_section');
    if(id==='2421290176')assert(!row.analysis.cardView.featuredResources.includes(expected[id]),'buttons_as_skin');
    for(const asset of old.analysis.pricingAssets??[])assert(row.analysis.pricingAssets.some(a=>a.name===asset.name&&a.evidenceKind===asset.evidenceKind),'prior_pricing_asset_missing');
    assert.deepEqual(row.analysis.currencyPattern,old.analysis.currencyPattern);
    assert.deepEqual(row.analysis.rankAuthorityReview,old.analysis.rankAuthorityReview);
    const pricing=loadPricing();
    row.pricingEvidence={version:1,sourceContentHash:row.contentHash,assets:row.analysis.pricingAssets,bindingClass:bindingClass(row,config.version.documents.model)};
    row.appliedPricingHash=pricing.hash;
    await fs.mkdir('app/watch-data',{recursive:true});
    await fs.writeFile('app/watch-data/pricing-calculations.json',JSON.stringify({version:1,byKey:op.calculations??{}}));
    card=compactCard(row,{publicQuestionUrl:await publishPublicAsk(store,row),askAi:false});
    original=messageView(observed);
    payload=correctionPayload(observed,card,row.sourceUrl);
    delete payload.components;
    row.publishedHash=digest({...card,components:observed.components??[]});
    intent={status:'prepared',release:plan.after,beforeRowHash:digest(old),rowHash:await put(row),cardHash:await put(card),beforeHash:await put(original),payloadHash:await put(payload),at:new Date().toISOString()};
    await store.transact(data=>{
     assertQuiescent(data,plan.after);const o=data.metadata.hourly;
     assert.equal(digest(o.records[id]),intent.beforeRowHash);
     o.fixedReferenceRepairs??={};assert(!o.fixedReferenceRepairs[id]);o.fixedReferenceRepairs[id]=intent;
    });
   }
   let visible=false;try{assertCorrected(original,observed,card,row.sourceUrl);visible=true;}catch{}
   if(repairAction(intent.status,visible)==='patch'){
    assert.deepEqual(messageView(observed),original);
    await verifyConfig();
    await store.transact(data=>{
     assertQuiescent(data,plan.after);const o=data.metadata.hourly;
     assert.equal(digest(o.records[id]),intent.beforeRowHash);
     const p=o.fixedReferenceRepairs[id];assert.equal(p.status,'prepared');p.status='patch_unknown';
    });
    try{await request(url,{method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload)});}catch{}
   }
   const checked=await request(url);verifyIdentity(old,checked,target);assertCorrected(original,checked,card,row.sourceUrl);
   const afterHash=await put(messageView(checked));
   await verifyConfig();
   await store.transact(data=>{
    assertQuiescent(data,plan.after);const o=data.metadata.hourly,p=o.fixedReferenceRepairs[id];
    assert.equal(p.rowHash,intent.rowHash);
    if(p.status==='confirmed'){assert.equal(digest(o.records[id]),digest(row));return;}
    assert.equal(digest(o.records[id]),p.beforeRowHash);o.records[id]=row;
    Object.assign(p,{status:'confirmed',afterHash,checkedAt:new Date().toISOString()});
   });
   receipts.push({id,status:'confirmed',messageId:old.messageId,channelId:old.discordChannelId,afterHash,newCards:0});
  }catch(error){
   receipts.push({id,status:'needs_review',code:/^[a-z_0-9]+$/i.test(error.message)?error.message:'repair_precondition_failed'});
  }
 }
}finally{
 t.close();
 await fs.writeFile('listing-resources-repair-receipts.json',JSON.stringify(receipts,null,2));
 console.log(JSON.stringify(receipts));
}
if(receipts.some(r=>r.status==='needs_review'))process.exitCode=1;
