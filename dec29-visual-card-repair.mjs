import fs from 'node:fs/promises';
import assert from 'node:assert/strict';
import {digest} from './app/cloud-state/storage.mjs';
import {R2Transport} from './app/cloud-state/r2-transport.mjs';
import {ObjectSnapshotStore} from './app/cloud-state/object-store.mjs';
import {readVersion} from './app/configuration/versions.mjs';
import {applyRunConfig} from './app/configuration/runner-config.mjs';
import {assertCorrected,assertQuiescent,repairAction} from './fixed-card-repair-policy.mjs';

const env=process.env,star=env.REPAIR_PLAN==='star';
assert(star||env.REPAIR_PLAN===undefined);
const plan=JSON.parse(await fs.readFile(star?'dec29-star-card-repair-plan.json':'dec29-visual-card-repair-plan.json'));
const proofName=star?'dec29-star-card-repair.yml':'dec29-visual-card-repair.yml';
const preview=env.REPAIR_MODE==='preview';
assert(preview||env.REPAIR_MODE==='apply');
assert.equal(env.GITHUB_REPOSITORY,'smallight0623-design/market-pilot-hourly-runner');
assert.equal(env.GITHUB_REF,'refs/heads/main');
assert.equal(env.APPROVED_PACKAGE_SHA,plan.release);
assert.equal(digest(await fs.readFile('hourly-package.zip')),plan.release);

async function github(path){
 const res=await fetch('https://api.github.com/repos/'+env.GITHUB_REPOSITORY+path,{headers:{Authorization:'Bearer '+env.GITHUB_TOKEN,'User-Agent':'listing-resource-repair'},redirect:'error',signal:AbortSignal.timeout(15000)});
 assert(res.ok,'github_read_failed');return res.json();
}
if(!preview){
 assert.equal((await github('/actions/workflows/hourly-push.yml')).state,'disabled_manually');
 for(const w of ['hourly-push.yml','facebook-resume.yml'])assert((await github('/actions/workflows/'+w+'/runs?per_page=50')).workflow_runs.every(r=>r.status==='completed'),'active_run');
 const prior=await github('/actions/runs/'+env.PREVIEW_RUN);
 assert.equal(prior.path,'.github/workflows/'+proofName);
 assert.equal(prior.conclusion,'success');
 assert.equal(prior.head_sha,env.GITHUB_SHA);
}
const t=new R2Transport({endpoint:env.R2_ENDPOINT,bucket:'market-pilot-state-trial',prefix:'i015-trial/hourly-live-v1',accessKeyId:env.R2_ACCESS_KEY_ID,secretAccessKey:env.R2_SECRET_ACCESS_KEY},{maxRequests:2400,maxUploadBytes:180*1024*1024});
const store=new ObjectSnapshotStore(t,{compressSnapshots:true,cacheSnapshots:true,reuseOwnedSegments:true,maxBlobCacheBytes:16*1024*1024});
const cs={get:(k,m)=>t.getConfig(k,m),putIf:(k,b,c)=>t.putConfig(k,b,c)};
const receipts=[];
const approved=star&&!preview?JSON.parse(await fs.readFile('preview/dec29-visual-card-repair-receipts.json')):null;
try {
 const config=await readVersion(cs,{expectedReleaseHash:plan.release}),docHash=config.version.documentHash;
 const library=config.version.documents.library;
 assert.equal(docHash,plan.documentHash);
 await applyRunConfig({transport:cs,root:'./app',releaseHash:plan.release});
 const {applyPatternSkinAuthority}=await import('./app/cloud-state/pattern-authority.mjs');
 const {mergePossibleResources}=await import('./app/resource-library/possible-resources.mjs');
 const {bindingClass,buildPricingInventory}=await import('./app/pricing-inventory.mjs');
 const {loadPricing,calculatePricing}=await import('./app/pricing-model.mjs');
 const {compactCard}=await import('./app/discord-card.mjs');
 const {publishPublicAsk}=await import('./app/public-ask.mjs');
 const {loadDeliveryRoutes}=await import('./app/discord-routing/runtime.mjs');
 const {deliverySource,validateTarget}=await import('./app/market-sources.mjs');
 const {webhookUrl}=await import('./app/discord-watch.mjs');
 const {correctionPayload,verifyIdentity,messageView}=await import('./app/recheck/discord.mjs');
 await loadDeliveryRoutes({get:(k,m)=>t.getDiscord(k,m)},env);
 const put=async value=>(await store.putBlob(Buffer.from(JSON.stringify(value)))).hash;
 const get=async hash=>JSON.parse(await store.getBlob(hash,{fresh:true}));
 const request=async(url,init={})=>{
  const res=await fetch(url,{...init,redirect:'error',signal:AbortSignal.timeout(14000)});
  if(res.status===404)return null;
  assert(res.ok,'discord_http_'+res.status);return res.json();
 };
 const verifyConfig=async()=>assert.equal((await readVersion(cs,{expectedReleaseHash:plan.release})).version.documentHash,docHash);
 for(const sample of plan.samples){
  const {id}=sample;
  try{
   const initial=await store.read();if(!preview)assertQuiescent(initial.data,plan.release);
   const op=initial.data.metadata.hourly,old=op.records[id];
   if(!old||old.display?.removedAt||old.lifecycle?.deletedAt){receipts.push({id,status:'original_card_inactive'});continue;}
   assert.equal(old.title,sample.title);
   assert.equal(old.askingPrice,sample.askingPrice);
   assert.equal(old.messageId,sample.messageId);
   assert.equal(old.discordChannelId,sample.channelId);
   assert.deepEqual(old.hourlyImages.map(i=>i.sha256),sample.allImages);
   const source=new URL(old.sourceUrl);
   assert.equal(source.origin,'https://www.8591.com.tw');
   assert.equal(source.pathname,'/v3/mall/detail/'+id);
   const listing=await fetch(source,{redirect:'manual',signal:AbortSignal.timeout(10000)});
   const html=await listing.text();
   if(listing.status!==200||!html.match(/<title[^>]*>[^<]+/i)?.[0].includes('8591')||!html.includes(id)||/<h4[^>]*>[^<]*(?:下架|刪除|不存在|售出)/u.test(html)){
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
   assert(!Object.values(op.outbox??{}).some(a=>a.id===id&&['started','unknown'].includes(a.status)),'unresolved_delivery');
   const prior=op.fixedReferenceRepairs?.[id];
   const planHash=digest(sample);
   let prices=null;
   let row,card,original,payload,intent=prior;
   if(intent){
    assert.equal(intent.release,plan.release);
    assert.equal(intent.planHash,planHash);prices=intent.prices;
    row=await get(intent.rowHash);card=await get(intent.cardHash);original=await get(intent.beforeHash);payload=await get(intent.payloadHash);
   }else{
    row=structuredClone(old);
    const checkpoint=await get(sample.checkpoint);
    assert.deepEqual(checkpoint.hydrated.images.map(i=>i.sha256),sample.allImages);
    const image=checkpoint.adopted.images[sample.imageIndex-1];
    assert.equal(image.sourceSha256,sample.imageSha);
    assert.equal(digest(await store.getBlob(sample.imageSha,{fresh:true})),sample.imageSha);
    const pattern=structuredClone(old.analysis.visualPattern),slot=pattern.images[sample.imageIndex-1],hit=sample.hit;
    assert.equal(slot.sourceSha256,sample.imageSha);
    assert.equal(slot.width,image.width);assert.equal(slot.height,image.height);
    assert(!pattern.images.some(i=>i.matches.some(m=>m.libraryId===hit.libraryId)));
    const entry=library.entries.find(e=>e.id===hit.libraryId&&e.name===hit.name&&e.enabled&&e.possibleResourceEnabled===true);
    assert(entry,'skin_not_enabled');
    const {geometry}=hit;
    assert(hit.inliers>=16&&hit.inliers<=geometry.pairs&&hit.inliers/geometry.pairs>=.25&&geometry.lead>=8&&geometry.queryCoverage>=.10&&geometry.referenceCoverage>=.02);
    assert(hit.box[0]>=0&&hit.box[1]>=0&&hit.box[2]<=slot.width&&hit.box[3]<=slot.height&&hit.box[2]>hit.box[0]&&hit.box[3]>hit.box[1]);
    slot.matches.push({libraryId:hit.libraryId,name:hit.name,box:hit.box,inliers:hit.inliers,route:'reviewed_dinov3_aliked',sourceSha256:sample.imageSha,geometry,similarity:hit.similarity});
    row.analysis=applyPatternSkinAuthority(row.analysis,row,library,{report:pattern,textReport:row.analysis.cellTextEvidence,sourceImages:row.hourlyImages});
    row.analysis=mergePossibleResources(row.analysis,row,library,{separateSellerResources:true});
    assert([...row.analysis.cardView.featuredResources??[],...row.analysis.cardView.possibleResources??[]].includes(sample.hit.name),'resource_not_visible');
    assert(row.analysis.pricingAssets.some(a=>a.name===sample.hit.name&&a.imageIndex===sample.imageIndex),'resource_not_priced');
    for(const asset of old.analysis.pricingAssets??[])assert(row.analysis.pricingAssets.some(a=>a.name===asset.name&&a.evidenceKind===asset.evidenceKind),'prior_pricing_asset_missing');
    assert.deepEqual(row.analysis.currencyPattern,old.analysis.currencyPattern);
    assert.deepEqual(row.analysis.rankAuthorityReview,old.analysis.rankAuthorityReview);
    const pricing=loadPricing();
    row.pricingEvidence={version:1,sourceContentHash:row.contentHash,assets:row.analysis.pricingAssets,bindingClass:bindingClass(row,config.version.documents.model)};
    row.appliedPricingHash=pricing.hash;
    await fs.mkdir('app/watch-data',{recursive:true});
    await fs.writeFile('app/watch-data/pricing-calculations.json',JSON.stringify({version:1,byKey:op.calculations??{}}));
    const priceFields=m=>m.embeds.find(e=>e.url===row.sourceUrl).fields.find(f=>f.name==='價格（台幣）').value;
    const numbers=value=>['估值','收購價'].map(label=>Number(value.split('\n').find(line=>line.includes(label))?.match(/NT\$(\d+)/)?.[1]));
    const oldNumbers=numbers(priceFields(observed));
    const estimate=calculatePricing(buildPricingInventory(row),pricing);
    prices={beforeEstimate:oldNumbers[0],beforeBuy:oldNumbers[1],estimate:estimate.estimateTwd,buy:estimate.buyTwd};
    assert(Object.values(prices).every(Number.isSafeInteger),'price_evidence_invalid');
    if(star){
     const rule=config.version.documents.tiers.skinRules.find(r=>r.name===sample.hit.name);
     const tier=config.version.documents.tiers.tiers.find(r=>r.id===rule?.tier);
     assert.equal(tier?.id,'unclassified');assert.equal(tier.unitTwd,0);
     assert(estimate.missing.some(x=>x.name===sample.hit.name&&x.kind==='unpriced_resource'));
    }
    if(approved){
     const a=approved.find(r=>r.id===id&&r.status==='preview_verified');
     assert.equal(a?.planHash,planHash);assert.deepEqual(a.prices,prices);
     assert.equal(a.messageId,old.messageId);assert.equal(a.channelId,old.discordChannelId);
    }
    if(preview){
     card=compactCard(row,{askAi:false});
     assert.deepEqual(numbers(priceFields(card)),[prices.estimate,prices.buy]);
     receipts.push({id,status:'preview_verified',messageId:old.messageId,channelId:old.discordChannelId,skin:sample.hit.name,prices,planHash});
     continue;
    }
    card=compactCard(row,{publicQuestionUrl:await publishPublicAsk(store,row),askAi:false});
    original=messageView(observed);
    payload=correctionPayload(observed,card,row.sourceUrl);
    delete payload.components;
    row.publishedHash=digest({...card,components:observed.components??[]});
    intent={status:'prepared',release:plan.release,planHash,prices,beforeRowHash:digest(old),rowHash:await put(row),cardHash:await put(card),beforeHash:await put(original),payloadHash:await put(payload),at:new Date().toISOString()};
    await store.transact(data=>{
     assertQuiescent(data,plan.release);const o=data.metadata.hourly;
     assert.equal(digest(o.records[id]),intent.beforeRowHash);
     o.fixedReferenceRepairs??={};assert(!o.fixedReferenceRepairs[id]);o.fixedReferenceRepairs[id]=intent;
    });
   }
   if(preview)throw Error('existing_intent_requires_apply_readback');
   let visible=false;try{assertCorrected(original,observed,card,row.sourceUrl);visible=true;}catch{}
   if(repairAction(intent.status,visible)==='patch'){
    assert.deepEqual(messageView(observed),original);
    const second=await request(url);
    verifyIdentity(old,second,target);assert.deepEqual(messageView(second),original);
    await verifyConfig();
    await store.transact(data=>{
     assertQuiescent(data,plan.release);const o=data.metadata.hourly;
     assert.equal(digest(o.records[id]),intent.beforeRowHash);
     const p=o.fixedReferenceRepairs[id];assert.equal(p.status,'prepared');p.status='patch_unknown';
    });
    try{await request(url,{method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload)});}catch{}
   }
   const checked=await request(url);verifyIdentity(old,checked,target);assertCorrected(original,checked,card,row.sourceUrl);
   const afterHash=await put(messageView(checked));
   await verifyConfig();
   await store.transact(data=>{
    assertQuiescent(data,plan.release);const o=data.metadata.hourly,p=o.fixedReferenceRepairs[id];
    assert.equal(p.rowHash,intent.rowHash);
    if(p.status==='confirmed'){assert.equal(digest(o.records[id]),digest(row));return;}
    assert.equal(digest(o.records[id]),p.beforeRowHash);o.records[id]=row;
    Object.assign(p,{status:'confirmed',afterHash,checkedAt:new Date().toISOString()});
   });
   receipts.push({id,status:'confirmed',messageId:old.messageId,channelId:old.discordChannelId,afterHash,skin:sample.hit.name,prices,originalSendCount:originalSends.length,newCards:0});
  }catch(error){
   receipts.push({id,status:'needs_review',code:/^[a-z_0-9]+$/i.test(error.message)?error.message:'repair_precondition_failed'});
  }
 }
}finally{
 t.close();
 await fs.writeFile('dec29-visual-card-repair-receipts.json',JSON.stringify(receipts,null,2));
 console.log(JSON.stringify(receipts));
}
if(receipts.some(r=>r.status!==(preview?'preview_verified':'confirmed'))||receipts.length!==plan.samples.length)process.exitCode=1;
