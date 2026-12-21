import fs from 'node:fs/promises';import assert from 'node:assert/strict';import {createHash} from 'node:crypto';
import {R2Transport} from './app/cloud-state/r2-transport.mjs';import {readVersion} from './app/configuration/versions.mjs';
import {S3Client,GetObjectCommand} from '@aws-sdk/client-s3';
const e=process.env,p=JSON.parse(await fs.readFile('ocean-review-delta-plan.json'));
const t=new R2Transport({endpoint:e.R2_ENDPOINT,bucket:'market-pilot-state-trial',prefix:'i015-trial/hourly-live-v1',accessKeyId:e.R2_ACCESS_KEY_ID,secretAccessKey:e.R2_SECRET_ACCESS_KEY},{maxRequests:20,maxUploadBytes:1});
const s=new S3Client({endpoint:e.R2_ENDPOINT,region:'auto',forcePathStyle:true,maxAttempts:1,credentials:{accessKeyId:e.R2_ACCESS_KEY_ID,secretAccessKey:e.R2_SECRET_ACCESS_KEY}});
try {
 const c=await readVersion({get:(k,m)=>t.getConfig(k,m)});assert.deepEqual(c.version.documents.library.catalog.featureBank,p.activeBank);
 for(const [field,ext] of [['metadataHash','json'],['npzHash','npz']]){
  const h=p.activeBank[field],r=await s.send(new GetObjectCommand({Bucket:'market-pilot-state-trial',Key:'i015-trial/hourly-live-v1/console-catalog-v1/features/'+h+'.'+ext}));assert(r.ContentLength<=40*1024*1024);
  const b=Buffer.from(await r.Body.transformToByteArray());assert.equal(createHash('sha256').update(b).digest('hex'),h);await fs.writeFile('app/visual-pattern/engine/reference-bank.'+ext,b);
 }
 console.log(JSON.stringify({status:'isolated_active_bank_verified',activeBank:p.activeBank,configRevision:c.version.revision,documentHash:c.version.documentHash,productionWrites:0}));
}finally{t.close();s.destroy();}
