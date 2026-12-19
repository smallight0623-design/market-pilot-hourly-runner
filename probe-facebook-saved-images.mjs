import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {S3Client,GetObjectCommand,PutObjectCommand} from '@aws-sdk/client-s3';
import {downloadFacebookImage} from './app/facebook/cloud-photo-source.mjs';
import https from 'node:https';
import {Readable} from 'node:stream';
import {lookup} from 'node:dns/promises';
const e=process.env,h='733bff5ab2593748e96053b54c0cb4e6c2ce594ff53e9bd57658aa9ae61814b4',sha=b=>createHash('sha256').update(b).digest('hex');
const s=new S3Client({endpoint:e.R2_ENDPOINT,region:'auto',forcePathStyle:true,maxAttempts:1,credentials:{accessKeyId:e.R2_ACCESS_KEY_ID,secretAccessKey:e.R2_SECRET_ACCESS_KEY}});
try{
 const response=await s.send(new GetObjectCommand({Bucket:'market-pilot-state-trial',Key:'diagnostics/fb-image-20261219/'+h+'.json'}));assert(response.ContentLength<65536);const bytes=Buffer.from(await response.Body.transformToByteArray());assert.equal(sha(bytes),h);const fixture=JSON.parse(bytes);assert.equal(fixture.version,1);assert.equal(fixture.images.length,6);
 const mode=e.IMAGE_NETWORK_MODE??'native';assert(['native','ipv4','compare'].includes(mode));
 const ipv4Fetch=(url,options)=>new Promise((resolve,reject)=>{const request=https.request(url,{method:'GET',family:4,rejectUnauthorized:true,signal:options.signal},response=>{const headers=Object.entries(response.headers).flatMap(([k,v])=>v===undefined?[]:[[k,Array.isArray(v)?v.join(', '):v]]);resolve(new Response(Readable.toWeb(response),{status:response.statusCode,headers}));});request.once('error',reject);request.end();});
 const dns=[];for(const host of new Set(fixture.images.map(x=>new URL(x.url).hostname))){try{const addresses=await lookup(host,{all:true});dns.push({host,ipv4:addresses.filter(x=>x.family===4).length,ipv6:addresses.filter(x=>x.family===6).length});}catch(error){dns.push({host,code:error.code});}}
 const sequence=mode==='compare'?['native','ipv4','ipv4','native']:[mode],results=[],deadline=Date.now()+180000;
 outer:for(const [sample,method]of sequence.entries())for(const [index,input]of fixture.images.entries()){
  if(Date.now()+21000>deadline)break outer;
  const start=performance.now();try{const image=await downloadFacebookImage(input.url,method==='ipv4'?{fetcher:ipv4Fetch}:{});results.push({sample,method,index,key:input.key,url:input.url,status:'readable',sha256:image.sha256,width:image.width,height:image.height,bytes:image.bytes.length,seconds:(performance.now()-start)/1000});}
  catch(error){const safe=v=>typeof v==='string'&&/^[A-Za-z0-9_]{1,100}$/.test(v)?v:null;results.push({sample,method,index,key:input.key,url:input.url,status:'failed',name:safe(error.name),code:safe(error.code),causeCode:safe(error.cause?.code),messageCode:safe(error.message),seconds:(performance.now()-start)/1000});}
 }
 const samples=sequence.map((method,sample)=>({sample,method,attempted:results.filter(r=>r.sample===sample).length,readable:results.filter(r=>r.sample===sample&&r.status==='readable').length}));
 for(let index=0;index<fixture.images.length;index++){const readable=results.filter(r=>r.index===index&&r.status==='readable');assert(new Set(readable.map(r=>r.sha256)).size<=1,'same_url_returned_different_bytes');}
 const report={at:new Date().toISOString(),kind:'current_cloud_read_of_six_pre_dispatch_failure_images',mode,samples,complete:results.length===sequence.length*fixture.images.length,dns,historicalCauseProven:false,results,sourceCalls:results.length,providerTriggers:0,scrappeyCalls:0,aiCalls:0,discordCalls:0,productionWrites:0};
 const body=Buffer.from(JSON.stringify(report)),hash=sha(body);await s.send(new PutObjectCommand({Bucket:'market-pilot-state-trial',Key:'diagnostics/fb-image-20261219/'+hash+'.json',Body:body,IfNoneMatch:'*'}));
 console.log(JSON.stringify({status:'isolated_image_read_evidence_saved',hash,mode,samples,complete:report.complete,readable:results.filter(r=>r.status==='readable').length,failed:results.filter(r=>r.status==='failed').map(r=>({sample:r.sample,index:r.index,name:r.name,code:r.code,causeCode:r.causeCode,messageCode:r.messageCode})),sourceCalls:results.length,providerTriggers:0,productionWrites:0}));
}finally{s.destroy();}
