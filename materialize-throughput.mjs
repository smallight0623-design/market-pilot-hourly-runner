import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {S3Client,GetObjectCommand,PutObjectCommand} from '@aws-sdk/client-s3';
const hash='727963978ae45cdee331f62980018d1bc0432034e185344f7f32c94c8eb59923',e=process.env;
const client=new S3Client({endpoint:e.R2_ENDPOINT,region:'auto',forcePathStyle:true,maxAttempts:1,credentials:{accessKeyId:e.R2_ACCESS_KEY_ID,secretAccessKey:e.R2_SECRET_ACCESS_KEY},requestChecksumCalculation:'WHEN_REQUIRED',responseChecksumValidation:'WHEN_REQUIRED'});
const key='i015-trial/hourly-live-v1/blobs/'+hash+'.blob',sha=b=>createHash('sha256').update(b).digest('hex');
async function get(Key){const r=await client.send(new GetObjectCommand({Bucket:'market-pilot-state-trial',Key}));assert(r.ContentLength<=96*1024*1024);return Buffer.from(await r.Body.transformToByteArray());}
try{
 let existing=null;try{existing=await get(key);}catch(error){if(error.$metadata?.httpStatusCode!==404)throw error;}
 if(existing){assert.equal(sha(existing),hash);console.log(JSON.stringify({status:'immutable_candidate_confirmed',hash,alreadyPresent:true}));}
 else{const b=await get('diagnostics/scrapling-20261217/'+hash+'.blob');assert.equal(sha(b),hash);try{await client.send(new PutObjectCommand({Bucket:'market-pilot-state-trial',Key:key,Body:b,IfNoneMatch:'*'}));}catch(error){if(error.$metadata?.httpStatusCode!==412)throw error;}assert.equal(sha(await get(key)),hash);console.log(JSON.stringify({status:'immutable_candidate_confirmed',hash,bytes:b.length}));}
}finally{client.destroy();}
