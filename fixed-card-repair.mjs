// Explicit single-message correction from sealed Linux qualification evidence.
// Never posts a new message, runs recognition, or retries uncertain PATCH work.
import fs from 'node:fs/promises';import assert from 'node:assert/strict';import {createHash} from 'node:crypto';
import {assertCorrected,repairAction,assertQuiescent} from './fixed-card-repair-policy.mjs';
import {R2Transport} from './app/cloud-state/r2-transport.mjs';import {ObjectSnapshotStore} from './app/cloud-state/object-store.mjs';
import {readVersion} from './app/configuration/versions.mjs';import {digest as hash} from './app/cloud-state/storage.mjs';import {applyRunConfig} from './app/configuration/runner-config.mjs';
const env=process.env,plan=JSON.parse(await fs.readFile('fixed-card-repair-plan.json')),sha=b=>createHash('sha256').update(b).digest('hex');
assert.equal(env.GITHUB_ACTIONS,'true');assert.equal(env.GITHUB_REPOSITORY,'smallight0623-design/market-pilot-hourly-runner');assert.equal(sha(await fs.readFile('hourly-package.zip')),plan.release);
const github=async path=>{const r=await fetch('https://api.github.com/repos/'+env.GITHUB_REPOSITORY+path,{headers:{Authorization:'Bearer '+env.GITHUB_TOKEN,'User-Agent':'fixed-card-repair'},redirect:'error',signal:AbortSignal.timeout(15000)});assert(r.ok,'github_read_failed');return r.json();};
assert.equal((await github('/actions/workflows/hourly-push.yml')).state,'disabled_manually');
for(const w of ['hourly-push.yml','facebook-resume.yml'])assert((await github('/actions/workflows/'+w+'/runs?per_page=100')).workflow_runs.every(r=>r.status==='completed'),'active_run');
const q=await github('/actions/runs/'+plan.qualificationRun);assert.equal(q.conclusion,'success');assert.equal(q.path,'.github/workflows/half-hour-verify.yml');
assert.equal(env.APPROVED_PACKAGE_SHA,plan.release);
const t=new R2Transport({endpoint:env.R2_ENDPOINT,bucket:'market-pilot-state-trial',prefix:'i015-trial/hourly-live-v1',accessKeyId:env.R2_ACCESS_KEY_ID,secretAccessKey:env.R2_SECRET_ACCESS_KEY},{maxRequests:1000,maxUploadBytes:180*1024*1024});
try{
 const store=new ObjectSnapshotStore(t,{compressSnapshots:true,cacheSnapshots:true,maxBlobCacheBytes:16*1024*1024}),cs={get:(k,m)=>t.getConfig(k,m),putIf:(k,b,c)=>t.putConfig(k,b,c)},config=await readVersion(cs,{expectedReleaseHash:plan.release});assert.equal(config.version.documentHash,plan.documentHash);
 const initial=await store.read();assertQuiescent(initial.data,plan.release);const oldRow=initial.data.metadata.hourly.records[plan.id];assert(oldRow&&!oldRow.excluded&&!oldRow.display?.removedAt,'record_not_active');assert.equal(oldRow.contentHash,plan.sourceContentHash);assert.equal(oldRow.messageId,plan.messageId);assert.deepEqual(oldRow.hourlyImages.map(i=>i.sha256),[plan.imageSha]);
 const prior=initial.data.metadata.hourly.fixedReferenceRepairs?.[plan.id];
 const blob=async h=>{const r=await t.get('blobs/'+h+'.blob',8*1024*1024);assert(r&&sha(r.bytes)===h,'evidence_blob_invalid');return JSON.parse(r.bytes);};
 await applyRunConfig({transport:cs,root:'./app',releaseHash:plan.release});
 const {adoptedPatternReport}=await import('./app/recognition/authority.mjs'),{validateAdoptedReport}=await import('./app/recognition/runtime.mjs'),{fixedAssetContext}=await import('./app/recognition/fixed-proof.mjs'),{applyPatternSkinAuthority}=await import('./app/cloud-state/pattern-authority.mjs'),{mergePossibleResources}=await import('./app/resource-library/possible-resources.mjs'),{bindingClass,buildPricingInventory}=await import('./app/pricing-inventory.mjs'),{calculatePricing,loadPricing}=await import('./app/pricing-model.mjs'),{compactCard}=await import('./app/discord-card.mjs'),{publishPublicAsk}=await import('./app/public-ask.mjs'),{loadDeliveryRoutes}=await import('./app/discord-routing/runtime.mjs'),{deliverySource,validateTarget}=await import('./app/market-sources.mjs'),{webhookUrl}=await import('./app/discord-watch.mjs'),{correctionPayload,verifyIdentity,messageView}=await import('./app/recheck/discord.mjs');
 await loadDeliveryRoutes({get:(k,m)=>t.getDiscord(k,m)},env);
 const request=async(url,init={})=>{for(let i=0;i<3;i++){const r=await fetch(url,{...init,redirect:'error',signal:AbortSignal.timeout(30000)});if(r.status===429){const seconds=Number((await r.json()).retry_after);assert(Number.isFinite(seconds)&&seconds>=0&&seconds<=50&&i<2,'discord_rate_limit');await new Promise(resolve=>setTimeout(resolve,seconds*1000+250));continue;}assert(r.ok,'discord_http_'+r.status);return r.json();}};
 const route=deliverySource(oldRow);assert.equal(route.channelId,oldRow.discordChannelId);const base=webhookUrl(env[route.webhookEnv+(oldRow.discordSenderKind==='application'?'_APPLICATION':'')]),target=validateTarget(route,await request(base));if(oldRow.discordSenderKind==='application')assert.equal(target.application_id,oldRow.discordApplicationId);
 const url=new URL(base.href+'/messages/'+oldRow.messageId);url.searchParams.set('with_components','true');const observed=await request(url);verifyIdentity(oldRow,observed,target);
 let row,card,original,payload,intent=prior;
 if(intent){assert.equal(intent.evidenceHash,plan.pipelineHash);assert.equal(intent.release,plan.release);row=await blob(intent.rowHash);card=await blob(intent.cardHash);original=await blob(intent.beforeHash);payload=await blob(intent.payloadHash);}
 else{
  const pipeline=await blob(plan.pipelineHash);assert.equal(pipeline.phase,'pipeline');const image=pipeline.adoptedReport.images.find(i=>i.sourceSha256===plan.imageSha);assert(image,'source_report_missing');const report={...pipeline.adoptedReport,images:[{...image,imageIndex:1}]},bytes=await fs.readFile('app/recognition/fixtures/ocean-heart-20261203.webp');assert.equal(sha(bytes),plan.imageSha);
  const bank=JSON.parse(await fs.readFile('app/recognition/learned-assets.json')).baseBankIdentity,liveBank=config.version.documents.library.catalog.featureBank;for(const key of ['metadataHash','npzHash','fingerprint'])assert.equal(liveBank[key],bank[key],'formal_bank_changed');validateAdoptedReport(report,[{bytes}],bank,fixedAssetContext());
  const pattern=adoptedPatternReport(report,config.version.documents.library),ids=new Set(pattern.images.flatMap(i=>i.matches.map(m=>m.libraryId)));for(const m of oldRow.analysis.visualPattern.images.flatMap(i=>i.matches))assert(ids.has(m.libraryId),'prior_resource_missing');assert(ids.has(plan.requiredId),'ocean_not_adopted');
  row=structuredClone(oldRow);row.analysis=applyPatternSkinAuthority(row.analysis,row,config.version.documents.library,{report:pattern,textReport:row.analysis.cellTextEvidence,sourceImages:row.hourlyImages});row.analysis=mergePossibleResources(row.analysis,row,config.version.documents.library,{separateSellerResources:true});
  assert.deepEqual(row.analysis.currencyPattern,oldRow.analysis.currencyPattern);assert.deepEqual(row.analysis.rankAuthorityReview,oldRow.analysis.rankAuthorityReview);assert.equal(row.analysis.cardView.highestRank,oldRow.analysis.cardView.highestRank);assert.equal(row.analysis.cardView.totalMatches,oldRow.analysis.cardView.totalMatches);
  const pricing=loadPricing();row.pricingEvidence={version:1,sourceContentHash:row.contentHash,assets:row.analysis.pricingAssets,bindingClass:bindingClass(row,config.version.documents.model)};row.appliedPricingHash=pricing.hash;
  await fs.mkdir('app/watch-data',{recursive:true});await fs.writeFile('app/watch-data/pricing-calculations.json',JSON.stringify({version:1,byKey:initial.data.metadata.hourly.calculations??{}}));
  const estimate=calculatePricing(buildPricingInventory(row),pricing),publicQuestionUrl=await publishPublicAsk(store,row);card=compactCard(row,{publicQuestionUrl,askAi:false});original=messageView(observed);payload=correctionPayload(observed,card,row.sourceUrl);delete payload.components;
  // Keep the prior ledger immutable; the new calculation has no stale link.
  row.publishedHash=hash({...card,components:observed.components??[]});
  const put=async value=>(await store.putBlob(Buffer.from(JSON.stringify(value)))).hash;
  intent={status:'prepared',release:plan.release,evidenceHash:plan.pipelineHash,beforeRowHash:hash(oldRow),rowHash:await put(row),cardHash:await put(card),beforeHash:await put(original),payloadHash:await put(payload),estimateTwd:estimate.estimateTwd,buyTwd:estimate.buyTwd,at:new Date().toISOString()};
  await store.transact(data=>{assertQuiescent(data,plan.release);assert.equal(hash(data.metadata.hourly.records[plan.id]),intent.beforeRowHash);data.metadata.hourly.fixedReferenceRepairs??={};assert(!data.metadata.hourly.fixedReferenceRepairs[plan.id]);data.metadata.hourly.fixedReferenceRepairs[plan.id]=intent;});
 }
 let visible=false;try{assertCorrected(original,observed,card,row.sourceUrl);visible=true;}catch{}
 if(repairAction(intent.status,visible)==='patch'){
  assert.deepEqual(messageView(observed),original,'message_changed_before_patch');
  const second=await request(url);verifyIdentity(oldRow,second,target);assert.deepEqual(messageView(second),original,'message_changed_before_patch');
  assert.equal((await readVersion(cs)).version.documentHash,plan.documentHash);
  await store.transact(data=>{assertQuiescent(data,plan.release);assert.equal(hash(data.metadata.hourly.records[plan.id]),intent.beforeRowHash);const p=data.metadata.hourly.fixedReferenceRepairs[plan.id];assert.equal(p.status,'prepared');p.status='patch_unknown';});
  // Any ambiguous response is reconciled by GET. No second PATCH is sent.
  try{await request(url,{method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload)});}catch{}
 }
 const checked=await request(url);verifyIdentity(oldRow,checked,target);assertCorrected(original,checked,card,row.sourceUrl);const afterHash=(await store.putBlob(Buffer.from(JSON.stringify(messageView(checked))))).hash;
 assert.equal((await readVersion(cs)).version.documentHash,plan.documentHash);
 await store.transact(data=>{assertQuiescent(data,plan.release);const o=data.metadata.hourly,p=o.fixedReferenceRepairs[plan.id];assert.equal(p.evidenceHash,plan.pipelineHash);if(p.status==='confirmed'){assert.equal(hash(o.records[plan.id]),hash(row));return;}assert.equal(hash(o.records[plan.id]),p.beforeRowHash);o.records[plan.id]=row;Object.assign(p,{status:'confirmed',afterHash,checkedAt:new Date().toISOString()});});
 let projection='confirmed';try{const {publishProjection}=await import('./app/console-projection.mjs');const previous=await t.getProjection('console-projection-v1/body.json',2*1024*1024),ai=previous&&JSON.parse(previous.bytes).capabilities?.ai===true;await publishProjection({store,transport:t,env:{...env,RELAYROUTER_API_KEY:ai?'available':undefined}});}catch{projection='deferred';}
 const receipt={status:'confirmed',id:plan.id,messageId:row.messageId,release:plan.release,evidenceHash:plan.pipelineHash,afterHash,estimateTwd:intent.estimateTwd,buyTwd:intent.buyTwd,resources:row.analysis.pricingAssets.filter(a=>a.type==='skin').map(a=>a.name),newCards:0,sourceCalls:0,modelCalls:0,projection};await fs.writeFile('fixed-card-repair-receipt.json',JSON.stringify(receipt,null,2));console.log(JSON.stringify(receipt));
}finally{t.close();}
