import fs from 'node:fs/promises';import path from 'node:path';import assert from 'node:assert/strict';import {createHash} from 'node:crypto';import {S3Client,GetObjectCommand} from '@aws-sdk/client-s3';import {bundleConfig} from './bootstrap.mjs';
const e=process.env,config=bundleConfig(e),manifest=JSON.parse(await fs.readFile('app/recognition/learned-assets.json')),bank=manifest.baseBankIdentity,sha=b=>createHash('sha256').update(b).digest('hex');
const client=new S3Client({endpoint:config.endpoint,region:'auto',forcePathStyle:true,maxAttempts:1,credentials:{accessKeyId:e.R2_ACCESS_KEY_ID,secretAccessKey:e.R2_SECRET_ACCESS_KEY}});
try{
 for(const [hash,extension,max] of [[bank.metadataHash,'json',1024*1024],[bank.npzHash,'npz',40*1024*1024]]){
  assert(/^[a-f0-9]{64}$/.test(hash));const result=await client.send(new GetObjectCommand({Bucket:config.bucket,Key:'i015-trial/hourly-live-v1/console-catalog-v1/features/'+hash+'.'+extension}));assert(result.ContentLength<=max);const b=Buffer.from(await result.Body.transformToByteArray());assert(b.length<=max);assert.equal(sha(b),hash);await fs.writeFile(path.join('app/visual-pattern/engine','reference-bank.'+extension),b);
 }
 const metadata=JSON.parse(await fs.readFile('app/visual-pattern/engine/reference-bank.json'));assert.equal(metadata.bankSha256,bank.npzHash);assert.equal(metadata.sourceReferenceSha256,bank.fingerprint);assert.equal(metadata.referenceCount,bank.referenceCount);console.log(JSON.stringify({event:'qualified_skin_bank_installed',references:metadata.referenceCount,metadataHash:bank.metadataHash,npzHash:bank.npzHash}));
}finally{client.destroy();}
