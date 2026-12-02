import assert from 'node:assert/strict';import {createHash} from 'node:crypto';
import {R2Transport} from './app/cloud-state/r2-transport.mjs';import {ObjectSnapshotStore} from './app/cloud-state/object-store.mjs';import {readVersion} from './app/configuration/versions.mjs';import {validateModel,calculatePricing} from './app/pricing-model.mjs';import {buildPricingInventory} from './app/pricing-inventory.mjs';import {createAlertPublisher,formalAlertItem} from './app/alerts/publisher.mjs';import {readAlertSettings} from './app/alerts/settings.mjs';import {evaluateAlerts} from './app/alerts/rules.mjs';
const e=process.env;assert.equal(e.GITHUB_RUN_ATTEMPT,'1');assert(['inspect','deliver'].includes(e.ALERT_MODE));
const t=new R2Transport({endpoint:e.R2_ENDPOINT,bucket:'market-pilot-state-trial',prefix:'i015-trial/hourly-live-v1',accessKeyId:e.R2_ACCESS_KEY_ID,secretAccessKey:e.R2_SECRET_ACCESS_KEY},{maxRequests:1000,maxUploadBytes:8*1024*1024});
try{
 const config=await readVersion({get:(k,m)=>t.getConfig(k,m)},{expectedReleaseHash:e.APPROVED_PACKAGE_SHA}),pricing=validateModel(config.version.documents.model,config.version.documents.tiers),settings=await readAlertSettings({get:(k,m)=>t.getAlerts(k,m)});
 assert.equal(settings.value.userId,'1393161397822820423');assert.equal(settings.value.destination.channelId,'1577502958709637280');assert(settings.value.enabled);
 const store=new ObjectSnapshotStore(t,{compressSnapshots:true,cacheSnapshots:true,maxBlobCacheBytes:16*1024*1024}),snapshot=await store.read({select:s=>({hourly:s.metadata.hourly})}),op=snapshot.data.hourly;assert.equal(op.publisherReleaseHash,e.APPROVED_PACKAGE_SHA);
 const rows=Object.values(op.records).filter(r=>r.delivery==='confirmed'&&r.messageId&&r.discordChannelId&&Object.values(op.outbox).some(o=>o.id===r.id&&o.status==='confirmed'&&o.receipt?.messageId===r.messageId&&Date.now()-Date.parse(o.confirmedAt)<86400000));
 const choices=rows.map(row=>{const result=calculatePricing(buildPricingInventory(row),pricing),item=formalAlertItem(row,result,config.version.documents.library);return {row,item,matches:evaluateAlerts(settings.value,item)};}).filter(x=>x.matches.length).sort((a,b)=>b.item.estimateTwd/b.item.askingPrice-a.item.estimateTwd/a.item.askingPrice);
 if(e.ALERT_MODE==='inspect'){console.log(JSON.stringify({status:'eligible_confirmed_accounts',recipient:settings.value.userId,candidates:choices.slice(0,5).map(x=>({id:x.item.id,askingPrice:x.item.askingPrice,estimateTwd:x.item.estimateTwd,cp:x.item.estimateTwd/x.item.askingPrice}))}));}
 else{
  assert(/^\d+$/.test(e.ALERT_ITEM_ID??''));const chosen=choices.find(x=>x.item.id===e.ALERT_ITEM_ID);assert(chosen,'eligible_confirmed_account_required');
  const publish=createAlertPublisher({transport:t,webhook:e.DISCORD_WEBHOOK_URL_ALERTS,runId:e.GITHUB_RUN_ID}),result=await publish(chosen.item);assert.equal(result.status,'confirmed');
  const key='opportunity-alerts-v1/receipts/'+createHash('sha256').update(chosen.item.id).digest('hex')+'.json',receipt=JSON.parse((await t.getAlerts(key,65536)).bytes);assert(chosen.matches.every(m=>receipt.rules[m.ruleId]?.status==='confirmed'));
  assert.equal((await publish(chosen.item)).status,'already_recorded');console.log(JSON.stringify({status:'confirmed',itemId:chosen.item.id,recipient:settings.value.userId,channelId:result.channelId,messageId:result.messageId,duplicatePrevented:true}));
 }
}finally{t.close();}
