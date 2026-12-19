import fs from 'node:fs/promises';import assert from 'node:assert/strict';import {createHash} from 'node:crypto';import {S3Client,GetObjectCommand} from '@aws-sdk/client-s3';
import {installCatalogBank} from './app/catalog/runtime.mjs';
const e=process.env,s=new S3Client({endpoint:e.R2_ENDPOINT,region:'auto',forcePathStyle:true,maxAttempts:1,credentials:{accessKeyId:e.R2_ACCESS_KEY_ID,secretAccessKey:e.R2_SECRET_ACCESS_KEY}}),sha=b=>createHash('sha256').update(b).digest('hex'),prefix='i015-trial/hourly-live-v1/';
async function get(key,max){const r=await s.send(new GetObjectCommand({Bucket:'market-pilot-state-trial',Key:key}));assert(r.ContentLength<=max);return Buffer.from(await r.Body.transformToByteArray());}
try{
 const h='71003a3c27ae31a0e4c8881602ff19376723e8b7e6e5f0d2f42f20719d723110',b=await get('diagnostics/recognition-checkpoint-20261219/'+h+'.json',8*1024*1024);assert.equal(sha(b),h);const f=JSON.parse(b);assert.equal(f.hydrated.images.length,20);assert.equal(f.adopted.complete,true);
 await fs.mkdir('recognition-input',{recursive:true});let bytes=0;
 for(const [i,image]of f.hydrated.images.entries()){const raw=await get(prefix+'blobs/'+image.sha256+'.blob',5*1024*1024);assert.equal(sha(raw),image.sha256);bytes+=raw.length;await fs.writeFile('recognition-input/'+i+'.image',raw);}
 assert(bytes<=40*1024*1024);await fs.writeFile('recognition-input/fixture.private.json',b);
 await installCatalogBank(f.library,{get:async(key,max)=>({bytes:await get(prefix+key,max)})});
 console.log(JSON.stringify({event:'recognition_timing_inputs_verified',images:20,originalBytes:bytes,fixtureHash:h,sourceCalls:0,paidRequests:0,productionWrites:0}));
}finally{s.destroy();}
