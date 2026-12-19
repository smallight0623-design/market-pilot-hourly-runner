import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {S3Client,GetObjectCommand,PutObjectCommand} from '@aws-sdk/client-s3';
import {downloadFacebookImage} from './app/facebook/cloud-photo-source.mjs';
const e=process.env,h='733bff5ab2593748e96053b54c0cb4e6c2ce594ff53e9bd57658aa9ae61814b4',sha=b=>createHash('sha256').update(b).digest('hex');
const s=new S3Client({endpoint:e.R2_ENDPOINT,region:'auto',forcePathStyle:true,maxAttempts:1,credentials:{accessKeyId:e.R2_ACCESS_KEY_ID,secretAccessKey:e.R2_SECRET_ACCESS_KEY}});
try{
 const response=await s.send(new GetObjectCommand({Bucket:'market-pilot-state-trial',Key:'diagnostics/fb-image-20261219/'+h+'.json'}));assert(response.ContentLength<65536);const bytes=Buffer.from(await response.Body.transformToByteArray());assert.equal(sha(bytes),h);const fixture=JSON.parse(bytes);assert.equal(fixture.version,1);assert.equal(fixture.images.length,6);
 const results=[];for(const [index,input]of fixture.images.entries()){
  const start=performance.now();try{const image=await downloadFacebookImage(input.url);results.push({index,key:input.key,url:input.url,status:'readable',sha256:image.sha256,width:image.width,height:image.height,bytes:image.bytes.length,seconds:(performance.now()-start)/1000});}
  catch(error){const safe=v=>typeof v==='string'&&/^[A-Za-z0-9_]{1,100}$/.test(v)?v:null;results.push({index,key:input.key,url:input.url,status:'failed',name:safe(error.name),code:safe(error.code),causeCode:safe(error.cause?.code),messageCode:safe(error.message),seconds:(performance.now()-start)/1000});}
 }
 const report={at:new Date().toISOString(),kind:'current_cloud_read_of_six_pre_dispatch_failure_images',historicalCauseProven:false,results,sourceCalls:6,providerTriggers:0,scrappeyCalls:0,aiCalls:0,discordCalls:0,productionWrites:0};
 const body=Buffer.from(JSON.stringify(report)),hash=sha(body);await s.send(new PutObjectCommand({Bucket:'market-pilot-state-trial',Key:'diagnostics/fb-image-20261219/'+hash+'.json',Body:body,IfNoneMatch:'*'}));
 console.log(JSON.stringify({status:'isolated_image_read_evidence_saved',hash,readable:results.filter(r=>r.status==='readable').length,failed:results.filter(r=>r.status==='failed').map(r=>({index:r.index,name:r.name,code:r.code,causeCode:r.causeCode,messageCode:r.messageCode})),sourceCalls:6,providerTriggers:0,productionWrites:0}));
}finally{s.destroy();}
