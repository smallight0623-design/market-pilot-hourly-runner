import assert from 'node:assert/strict';import {S3Client,GetObjectCommand,PutObjectCommand} from '@aws-sdk/client-s3';import {marketDiscordPayload} from './weekly-renderer.mjs';
import {createHash} from 'node:crypto';import fs from 'node:fs/promises';
const e=process.env;assert.equal(e.GITHUB_RUN_ATTEMPT,'1');const key='i015-trial/hourly-live-v1/market-completed-v1/weekly/2026-11-23.json',channel='1574309598859497472',sdk=new S3Client({endpoint:e.R2_ENDPOINT,region:'auto',forcePathStyle:true,maxAttempts:1,credentials:{accessKeyId:e.R2_ACCESS_KEY_ID,secretAccessKey:e.R2_SECRET_ACCESS_KEY}}),object={Bucket:'market-pilot-state-trial',Key:key};
async function state(){const o=await sdk.send(new GetObjectCommand(object));assert(o.ContentLength<524288);return {value:JSON.parse(await o.Body.transformToString()),etag:o.ETag};}
async function remote(url,init={}){const r=await fetch(url,{...init,redirect:'error',signal:AbortSignal.timeout(20000)});assert(r.ok,'discord_http');return r.json();}
try{
 const saved=await state(),v=saved.value;assert.equal(v.status,'sent');assert.equal(v.channel,channel);assert.equal(v.week,'2026-11-23');assert(/^\d{17,20}$/.test(v.messageId));
 const payload=marketDiscordPayload(v.report,false);assert(payload.content.length<2000);assert.equal((payload.content.match(/\*\*[ABCD]｜/g)??[]).length,4);assert(!/補入|漏收|資源價格|價格調整/.test(payload.content));
 const url=new URL(e.DISCORD_WEBHOOK_URL_8591_WEEKLY);assert.equal(url.origin,'https://discord.com');assert(/^\/api(?:\/v10)?\/webhooks\/\d+\/[\w-]+$/.test(url.pathname));assert(!url.search&&!url.hash&&!url.username);const hook=await remote(url);assert.equal(hook.channel_id,channel);url.pathname+='/messages/'+v.messageId;
 const before=await remote(url);assert.equal(before.channel_id,channel);assert.equal(before.webhook_id,hook.id);const media=(before.attachments??[]).map(a=>({id:a.id,filename:a.filename}));
 const detail='https://market-pilot-console.smallight0623.workers.dev/market-sales.html?week='+v.week;assert(payload.content.includes('[詳細查看｜依差額由大到小]('+detail+')'));assert(payload.content.includes('```text'));
 // Only a fresh, confirmed prior presentation may be changed. An ambiguous
 // previous PATCH is reconciled by readback, never blindly repeated.
 const hash=s=>createHash('sha256').update(s).digest('hex'),rendererHash=hash(await fs.readFile('weekly-renderer.mjs')),version='c-table-details-v2';
 if(v.presentation?.status==='started'){assert.equal(v.presentation.version,version,'prior_presentation_uncertain');assert.equal(v.presentation.rendererHash,rendererHash);assert.equal(before.content,payload.content,'prior_patch_requires_review');assert.deepEqual(media,v.presentation.media);}
 const intent={...v,presentation:{version,status:'started',runId:e.GITHUB_RUN_ID,rendererHash,expectedContentHash:hash(payload.content),media}};
 await sdk.send(new PutObjectCommand({...object,IfMatch:saved.etag,Body:JSON.stringify(intent),ContentType:'application/json'}));
 // No attachment/component fields: preserve the original chart and controls.
 if(before.content!==payload.content){try{await remote(url,{method:'PATCH',headers:{'content-type':'application/json'},body:JSON.stringify({content:payload.content,allowed_mentions:{parse:[]}})});}catch{/* GET below resolves an ambiguous response without a second PATCH. */}}
 const after=await remote(url);assert.equal(after.id,v.messageId);assert.equal(after.channel_id,channel);assert.equal(after.content,payload.content);assert.deepEqual((after.attachments??[]).map(a=>({id:a.id,filename:a.filename})),media);const current=await state();assert.equal(current.value.presentation.runId,e.GITHUB_RUN_ID);await sdk.send(new PutObjectCommand({...object,IfMatch:current.etag,Body:JSON.stringify({...intent,presentation:{...intent.presentation,status:'confirmed',at:new Date().toISOString()}}),ContentType:'application/json'}));
 assert.deepEqual(after.components??[],before.components??[]);console.log(JSON.stringify({status:'confirmed',messageId:v.messageId,channel,sections:4,characters:payload.content.length,chartPreserved:true,gapTable:true,detailUrl:detail}));
}finally{sdk.destroy();}
