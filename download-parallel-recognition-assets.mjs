import fs from 'node:fs/promises';import path from 'node:path';import assert from 'node:assert/strict';import {createHash} from 'node:crypto';import {S3Client,GetObjectCommand} from '@aws-sdk/client-s3';import {bundleConfig} from './bootstrap.mjs';import {prepareRecognitionAssets} from './bootstrap-recognition.mjs';
await prepareRecognitionAssets({...process.env,RECOGNITION_ASSETS_REQUIRED:'1'});
const e=process.env,c=bundleConfig(e),client=new S3Client({endpoint:c.endpoint,region:'auto',forcePathStyle:true,maxAttempts:1,credentials:{accessKeyId:e.R2_ACCESS_KEY_ID,secretAccessKey:e.R2_SECRET_ACCESS_KEY}});
try{for(const[ext,hash]of [['json','a751255afc927a19a7c1e4532636b7e86ce70be78517678677a0c00aee7b2c12'],['npz','394ddd9cd59eeeaec4844f195c9a50096d90944b91c3fdf699e50c2176ea9eba']]){
 const r=await client.send(new GetObjectCommand({Bucket:c.bucket,Key:'i015-trial/hourly-live-v1/console-catalog-v1/features/'+hash+'.'+ext}));assert(r.ContentLength<=40*1024*1024);const bytes=Buffer.from(await r.Body.transformToByteArray());assert(bytes.length<=40*1024*1024);assert.equal(createHash('sha256').update(bytes).digest('hex'),hash);await fs.writeFile(path.join('app/visual-pattern/engine','reference-bank.'+ext),bytes);
}}finally{client.destroy();}
console.log(JSON.stringify({status:'exact_existing_learned_assets_and_active_bank_ready',productionWrites:0}));
