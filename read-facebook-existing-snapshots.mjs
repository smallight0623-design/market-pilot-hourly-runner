import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {S3Client,PutObjectCommand} from '@aws-sdk/client-s3';
const ids=['sd_mxstitmrur6l7s4om','sd_mxsvo0rw1pljfl1v2b','sd_mxszybfzqmgz8z5yw','sd_mxttynr92ihgsqanu'];
const e=process.env;assert(e.BRIGHTDATA_API_KEY&&!/[\r\n]/.test(e.BRIGHTDATA_API_KEY));
const results=[];
// Read existing completed snapshots only. No trigger, scrape, delivery or retry endpoint.
for(const id of ids){
 const parts={};for(const [name,path]of [['progress','progress/'+id],['records','snapshot/'+id+'?format=json']]){
  const r=await fetch('https://api.brightdata.com/datasets/v3/'+path,{method:'GET',headers:{Authorization:'Bearer '+e.BRIGHTDATA_API_KEY},redirect:'error',signal:AbortSignal.timeout(30000)});
  assert(Number(r.headers.get('content-length')??0)<8*1024*1024);const b=Buffer.from(await r.arrayBuffer());assert(b.length<8*1024*1024);parts[name]={status:r.status,body:JSON.parse(b)};
 }results.push({id,...parts});
}
const report={at:new Date().toISOString(),kind:'existing_snapshot_read_only',results,providerTriggers:0,sourceCalls:0,productionWrites:0};
const bytes=Buffer.from(JSON.stringify(report)),hash=createHash('sha256').update(bytes).digest('hex');
const s=new S3Client({endpoint:e.R2_ENDPOINT,region:'auto',forcePathStyle:true,maxAttempts:1,credentials:{accessKeyId:e.R2_ACCESS_KEY_ID,secretAccessKey:e.R2_SECRET_ACCESS_KEY}});
try{await s.send(new PutObjectCommand({Bucket:'market-pilot-state-trial',Key:'diagnostics/fb-provider-20261219/'+hash+'.json',Body:bytes,IfNoneMatch:'*'}));console.log(JSON.stringify({status:'existing_snapshot_evidence_saved',hash,snapshots:ids.length,providerTriggers:0,productionWrites:0}));}finally{s.destroy();}
