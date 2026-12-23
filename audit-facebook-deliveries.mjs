import fs from 'node:fs/promises';import assert from 'node:assert/strict';import {createHash} from 'node:crypto';
import {S3Client,GetObjectCommand} from '@aws-sdk/client-s3';import {downloadBundle} from './bootstrap.mjs';
import {decodeRoutes} from './app/facebook/registry.mjs';import {textFeedEntry} from './app/facebook/text-feed.mjs';import {cardParts} from './app/facebook/feed.mjs';
import {readbackImageNames} from './app/facebook/discord-transport.mjs';
const env=process.env,runId=env.FB_AUDIT_RUN_ID;assert(/^fb-\d+$/.test(runId??''));
const sdk=new S3Client({endpoint:env.R2_ENDPOINT,region:'auto',forcePathStyle:true,maxAttempts:1,credentials:{accessKeyId:env.R2_ACCESS_KEY_ID,secretAccessKey:env.R2_SECRET_ACCESS_KEY}}),prefix='i015-trial/hourly-live-v1/';
let gets=0,discordGets=0;const report={at:new Date().toISOString(),runId,status:'failed',failure:null,proofs:[],sourceTriggers:0,modelCalls:0,discordWrites:0,productionWrites:0};
const sha=b=>createHash('sha256').update(b).digest('hex');
async function get(key,max=32*1024*1024){assert(++gets<=35,'fb_audit_read_budget');assert(key==='facebook-feed-v1/state.json'||key==='console-facebook-discord-v1/current.json'||/^facebook-feed-v1\/bases-v1\/[a-f0-9]{64}\.json$/.test(key)||/^blobs\/[a-f0-9]{64}\.blob$/.test(key),'fb_audit_read_scope');const r=await sdk.send(new GetObjectCommand({Bucket:'market-pilot-state-trial',Key:prefix+key}));assert(Number.isSafeInteger(r.ContentLength)&&r.ContentLength<=max,'fb_audit_size');const bytes=Buffer.from(await r.Body.transformToByteArray());assert(bytes.length<=max);return bytes;}
const normalize=e=>({title:e?.title??null,url:e?.url??null,description:e?.description??null,color:e?.color??null,footer:e?.footer?.text??null,fields:(e?.fields??[]).map(f=>({name:f.name,value:f.value,inline:f.inline??false}))});
try{
 const raw=await get('facebook-feed-v1/state.json');let state=JSON.parse(raw);
 if(state.format==='fb-delta-v1'){await downloadBundle({...env,APPROVED_PACKAGE_SHA:'bf9ff02d6ed3603726dacf32674bccfe467d2eb643509ba16b8e9a660f90a35d'},{output:'audit-fb-decoder.mjs'});const {decodeCheckpoint}=await import('./audit-fb-decoder.mjs');state=await decodeCheckpoint(raw,key=>get(key));}
 const run=state.runs?.[runId];assert(run,'fb_audit_run_not_finalized');
 const registry=JSON.parse(await get('console-facebook-discord-v1/current.json',512*1024)),routes=decodeRoutes(registry,env.DISCORD_ROUTING_KEY,env.DISCORD_APPLICATION_ID);
 report.scheduledAt=run.at;report.collection=run.summary.collection;report.health=run.summary.health;report.outcomes=(run.summary.out??[]).reduce((a,r)=>(a[r.status]=(a[r.status]??0)+1,a),{});report.monthlyUsage=state.collectionBudget?.monthly??null;
 report.jobs=Object.values(state.jobs).filter(j=>j.executionRunId===runId||j.id===runId||j.id?.startsWith(runId+'-')).map(j=>({id:j.id,status:j.status,snapshotId:j.snapshotId,window:j.window,total:j.total,limitPerInput:j.limitPerInput,input:j.input,summary:j.summary}));
 report.legacyUnknownHolds=Object.values(state.feedReceipts??{}).filter(r=>['starting','unknown'].includes(r.status)).length;
 const seen=new Set();for(const item of run.summary.out??[]){
  if(item.status!=='sent')continue;assert(!seen.has(item.key),'fb_audit_duplicate_source_result');seen.add(item.key);
  const receipt=state.feedReceipts[item.key],post=state.posts[item.key];assert.equal(receipt.version,2);assert.equal(receipt.status,'sent');assert.equal(receipt.phase,'readback_confirmed');assert.equal(receipt.contentHash,post.contentHash);assert.equal(receipt.messages.length,1);
  const entry=textFeedEntry(post,{acceptBuy:true}),expected=cardParts(entry)[0];assert.equal(entry.direction,receipt.direction);
  const route=routes.find(r=>r.id===registry.active[entry.direction==='buy'?'facebook-buy':'facebook-feed']);assert(route&&receipt.channelId===route.channelId&&receipt.guildId===route.guildId,'fb_audit_direction_route_mismatch');
  const sent=receipt.messages[0];assert(/^\d{17,20}$/.test(sent.messageId));assert.equal(sent.messageId,receipt.observedMessageId);assert(/^[a-f0-9]{64}$/.test(sent.afterEvidenceHash??''));
  const saved=await get('blobs/'+sent.afterEvidenceHash+'.blob',200000);assert.equal(sha(saved),sent.afterEvidenceHash);const before=JSON.parse(saved);assert.equal(before.id,sent.messageId);assert.deepEqual(normalize(before.embeds?.[0]),normalize(expected.embeds[0]));
  assert(++discordGets<=20,'fb_audit_discord_read_budget');const response=await fetch(route.url+'/messages/'+sent.messageId,{method:'GET',redirect:'error',signal:AbortSignal.timeout(20000)});assert(response.ok,'fb_audit_discord_http_'+response.status);assert(Number(response.headers.get('content-length')??0)<=200000);const bytes=Buffer.from(await response.arrayBuffer());assert(bytes.length<=200000);const actual=JSON.parse(bytes);
  assert(actual.id===sent.messageId&&actual.channel_id===route.channelId&&actual.webhook_id===route.webhookId,'fb_audit_discord_identity');
  assert.deepEqual(normalize(actual.embeds?.[0]),normalize(expected.embeds[0]),'fb_audit_discord_embed_changed');
  assert((actual.content??'')===(before.content??''),'fb_audit_discord_content_changed');
  const savedImages=readbackImageNames(before),actualImages=readbackImageNames(actual);
  assert(savedImages.size===expected.imageReferences.length&&savedImages.size===sent.attachmentCount,'fb_audit_saved_image_count');
  assert(actualImages.size===savedImages.size&&[...savedImages].every(name=>actualImages.has(name)),'fb_audit_discord_images_changed');
  report.proofs.push({key:item.key,direction:entry.direction,sourceUrl:post.url,publishedAt:post.publishedAt,messageId:actual.id,channelId:actual.channel_id,images:actualImages.size,currentDiscordGet:true,savedEvidenceSha:sent.afterEvidenceHash,currentMessageSha:sha(bytes)});
 }
 report.verifiedDirections=[...new Set(report.proofs.map(p=>p.direction))];report.unverifiedDirections=['sale','buy'].filter(d=>!report.verifiedDirections.includes(d));
 report.status=report.proofs.length?'actual_collection_and_known_deliveries_read_back':report.health?.sourceErrors>0?'provider_error_no_delivery_sample':'no_eligible_delivery_sample';report.noNewDeliveryFailures=!(run.summary.out??[]).some(x=>['unknown','delivery_needs_review','delivery_preparation_failed','image_preparation_failed'].includes(x.status));
 report.limitations=['Checks returned samples and known receipts only; does not prove the supplier discovered every source post or exclude unrelated orphan messages in channel history.'];
}catch(error){report.failure=/^[a-zA-Z0-9_ -]{1,140}$/.test(error.message??'')?error.message:'fb_audit_validation_failed';process.exitCode=1;}
finally{sdk.destroy();report.r2Gets=gets;report.discordGets=discordGets;await fs.mkdir('audit-private',{recursive:true});await fs.writeFile('audit-private/facebook-delivery-audit.json',JSON.stringify(report,null,2));console.log(JSON.stringify({status:report.status,failure:report.failure,runId,verified:report.proofs.length,directions:report.proofs.reduce((a,r)=>(a[r.direction]=(a[r.direction]??0)+1,a),{}),discordGets,sourceTriggers:0,productionWrites:0}));}
