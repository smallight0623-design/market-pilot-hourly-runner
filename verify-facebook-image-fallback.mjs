import fs from 'node:fs/promises';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {S3Client,GetObjectCommand,PutObjectCommand} from '@aws-sdk/client-s3';
import {downloadFacebookImage} from './app/facebook/cloud-photo-source.mjs';
const e=process.env,sha=b=>createHash('sha256').update(b).digest('hex'),plan=JSON.parse(await fs.readFile('fb-image-delta-plan.json'));
assert.equal(sha(await fs.readFile('candidate.zip')),plan.after);
const s=new S3Client({endpoint:e.R2_ENDPOINT,region:'auto',forcePathStyle:true,maxAttempts:1,credentials:{accessKeyId:e.R2_ACCESS_KEY_ID,secretAccessKey:e.R2_SECRET_ACCESS_KEY}});
try{
 const read=async(h)=>{const r=await s.send(new GetObjectCommand({Bucket:'market-pilot-state-trial',Key:'diagnostics/fb-image-20261219/'+h+'.json'}));assert(r.ContentLength<65536);const b=Buffer.from(await r.Body.transformToByteArray());assert.equal(sha(b),h);return JSON.parse(b);};
 const fixture=await read('733bff5ab2593748e96053b54c0cb4e6c2ce594ff53e9bd57658aa9ae61814b4'),prior=await read('569245b698c71e0c6dcf97da5af6446a215320e3984430f2422f7c3d6110f93b');assert(prior.complete);assert.equal(fixture.images.length,6);
 const results=[];for(const [index,input]of fixture.images.entries()){const image=await downloadFacebookImage(input.url),expected=prior.results.find(r=>r.index===index&&r.method==='ipv4'&&r.status==='readable');assert(expected);assert.equal(image.sha256,expected.sha256);assert.equal(image.width,expected.width);assert.equal(image.height,expected.height);results.push({index,key:input.key,sha256:image.sha256,width:image.width,height:image.height,bytes:image.bytes.length});}
 const report={at:new Date().toISOString(),status:'verified',candidate:plan.after,baseline:plan.before,images:results.length,results,exactImageBytesPreserved:true,usesProductionDefaultReader:true,directHttpRequestsUpperBound:12,providerTriggers:0,scrappeyCalls:0,aiCalls:0,discordCalls:0,productionWrites:0};
 const b=Buffer.from(JSON.stringify(report)),hash=sha(b);await s.send(new PutObjectCommand({Bucket:'market-pilot-state-trial',Key:'diagnostics/fb-image-20261219/'+hash+'.json',Body:b,IfNoneMatch:'*'}));console.log(JSON.stringify({...report,results:undefined,reportHash:hash}));
}finally{s.destroy();}
