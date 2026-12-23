import fs from 'node:fs/promises';import assert from 'node:assert/strict';import {createHash} from 'node:crypto';
import {S3Client,GetObjectCommand,PutObjectCommand} from '@aws-sdk/client-s3';import {downloadBundle} from './bootstrap.mjs';
import {openFacebookStore,acquireFacebookLease,releaseFacebookLease} from './app/facebook/cas-store.mjs';import {client} from './app/facebook/collector.mjs';import {collectionCapacity,collectionUsage} from './app/facebook/collection-accounting.mjs';import {trialPolicy} from './app/facebook/trial-policy.mjs';
import {operation,dataset,urls,reserveDirectPostDiagnostic} from './fb-direct-post-probe-policy.mjs';
const e=process.env,mode=e.FB_DATE_PROBE_MODE;assert(['start','resume'].includes(mode));assert.equal(e.GITHUB_RUN_ATTEMPT,'1');assert.equal(e.PAID_8591_ENABLED,'false');assert.equal(e.PAID_FB_COLLECTION_ENABLED,'true');assert.equal(e.FB_APPROVED_PACKAGE_SHA,'204309eda28c21809936f1b86ddd6707ce1ceb0f56a23e3035d8271f75cd60ca');
assert.deepEqual(JSON.parse(e.FB_COLLECTION_LIMITS),{version:1,maxPostsPerRun:20,monthlyReservedRecords:4000});for(const k of ['RELAYROUTER_API_KEY','SCRAPPEY_API_KEY','DISCORD_ROUTING_KEY'])assert(!e[k],'fb_probe_unneeded_credentials');
const trial=trialPolicy(JSON.parse(e.FB_OBSERVATION_TRIAL),Date.now());assert(trial.active);const budget={trial,monthlyReservedRecords:4000},capacity=s=>collectionCapacity(s,budget,Date.now());
const sdk=new S3Client({endpoint:e.R2_ENDPOINT,region:'auto',forcePathStyle:true,maxAttempts:1,credentials:{accessKeyId:e.R2_ACCESS_KEY_ID,secretAccessKey:e.R2_SECRET_ACCESS_KEY}}),prefix='i015-trial/hourly-live-v1/',runId='fb-directprobe-'+e.GITHUB_RUN_ID,hash=b=>createHash('sha256').update(b).digest('hex');let calls=0,uploaded=0,providerReads=0,sourceTriggers=0,store,owned=false;
const report={at:new Date().toISOString(),operation,runId,mode,status:'failed',failure:null,cases:[],diagnosticPostsImported:0,discordWrites:0,aiCalls:0,billingPlanChanges:0};
async function rawGet(key,max=32*1024*1024){assert(key==='facebook-feed-v1/state.json'||key==='console-monitor-v1/current.json'||/^facebook-feed-v1\/bases-v1\/[a-f0-9]{64}\.json$/.test(key));assert(++calls<=160);const r=await sdk.send(new GetObjectCommand({Bucket:'market-pilot-state-trial',Key:prefix+key}));assert(Number.isSafeInteger(r.ContentLength)&&r.ContentLength<=max);const bytes=Buffer.from(await r.Body.transformToByteArray());assert(bytes.length<=max);return{bytes,etag:r.ETag};}
async function allowed(){const c=JSON.parse((await rawGet('console-monitor-v1/current.json',8192)).bytes);return c.paused===false&&c.projects?.['facebook-feed']===false;}
try{
 assert(await allowed(),'fb_probe_monitor_paused');await fs.mkdir('probe-private',{recursive:true});
 await downloadBundle({...e,APPROVED_PACKAGE_SHA:'bf9ff02d6ed3603726dacf32674bccfe467d2eb643509ba16b8e9a660f90a35d'},{output:'date-probe-checkpoint-codec.mjs'});
 const {decodeCheckpoint,prepareBase,encodeCheckpoint}=await import('./date-probe-checkpoint-codec.mjs');
 const object=await rawGet('facebook-feed-v1/state.json'),pointer=JSON.parse(object.bytes),base=prepareBase(pointer.format==='fb-delta-v1'?(await rawGet('facebook-feed-v1/bases-v1/'+pointer.base+'.json')).bytes:object.bytes);
 const initial=await decodeCheckpoint(object.bytes,async key=>(await rawGet(key)).bytes);const beforeFeedHash=hash(Buffer.from(JSON.stringify({posts:initial.posts,receipts:initial.feedReceipts,queue:initial.fbQueue,analyses:initial.fbAnalyses})));
 const transport={async get(key){assert.equal(key,'facebook-feed-v1/state.json');return{bytes:Buffer.from(JSON.stringify(initial)),etag:object.etag};},async putIf(key,bytes,condition){assert.equal(key,'facebook-feed-v1/state.json');assert(condition.etag&&!condition.absent);const body=encodeCheckpoint(base,JSON.parse(bytes));uploaded+=body.length;assert(++calls<=160&&uploaded<=256*1024*1024);try{const r=await sdk.send(new PutObjectCommand({Bucket:'market-pilot-state-trial',Key:prefix+key,Body:body,ContentType:'application/json',IfMatch:condition.etag}));assert(r.ETag);return{etag:r.ETag};}catch{throw Error('fb_probe_state_write_uncertain');}}};
 store=await openFacebookStore(transport);const acquired=await acquireFacebookLease(store,{runId,now:Date.now(),ttl:22*60000});if(!acquired.result){report.status='busy_no_source_calls';}else{
  owned=true;
  const provider=client({token:e.BRIGHTDATA_API_KEY});
  async function providerJson(path,options={}){
   const response=await fetch('https://api.brightdata.com/datasets/v3/'+path,{...options,headers:{Authorization:'Bearer '+e.BRIGHTDATA_API_KEY,'Content-Type':'application/json'},redirect:'error',signal:AbortSignal.timeout(45000)});
   assert(response.ok,'fb_direct_provider_http_'+response.status);const b=Buffer.from(await response.arrayBuffer());assert(b.length<=5*1024*1024);return {value:JSON.parse(b),bytes:b};
  }
  const schema=await providerJson('scrapers?dataset_id='+dataset);providerReads++;
  const items=Array.isArray(schema.value)?schema.value:schema.value.scrapers??schema.value.datasets??[schema.value],selected=items.filter(x=>x.id===dataset||x.dataset_id===dataset);assert.equal(selected.length,1);report.providerSchema={dataset,name:selected[0].name,methods:selected[0].scrapers};
  assert(Object.values(selected[0].scrapers??{}).some(x=>x.input_schema?.some(f=>f.name==='url'&&f.required===true)),'fb_direct_dataset_schema');
  const existing=Object.values(initial.jobs).find(j=>j.operation===operation);let job;
  if(mode==='start'){
   assert(!existing,'fb_direct_operation_already_started');assert(await allowed(),'fb_probe_monitor_paused');
   job=(await store.transact(s=>reserveDirectPostDiagnostic(s,{runId,now:Date.now(),capacity}))).result;
   let snapshot;try{sourceTriggers++;const result=await providerJson('trigger?dataset_id='+dataset+'&include_errors=true&limit_per_input=1',{method:'POST',body:JSON.stringify(job.input)});snapshot=result.value.snapshot_id;assert(/^sd?_[A-Za-z0-9]{8,80}$/.test(snapshot??''));}catch{await store.transact(s=>{s.jobs[job.id].status='unknown';s.jobs[job.id].errorCode='direct_trigger_unknown_no_retry';});throw Error('fb_direct_trigger_unknown_no_retry');}
   await store.transact(s=>{assert.equal(s.lease?.runId,runId);assert.equal(s.jobs[job.id].status,'starting');s.jobs[job.id].status='pending';s.jobs[job.id].snapshotId=snapshot;});job=(await store.read()).jobs[job.id];
  }else{assert(existing,'fb_direct_operation_not_started');job=existing;assert.equal(job.status,'pending');}
  for(let n=0;n<25;n++){
   if(!await allowed())break;providerReads++;const p=await provider.progress(job.snapshotId);if(p.snapshot_id)assert.equal(p.snapshot_id,job.snapshotId);
   if(p.status==='failed'){await store.transact(s=>{s.jobs[job.id].status='failed';s.jobs[job.id].errorCode='direct_provider_failed_reservation_retained';});break;}
   if(p.status==='ready'){
    providerReads++;const response=await providerJson('snapshot/'+job.snapshotId+'?format=json'),rows=response.value;assert(Array.isArray(rows)&&rows.length<=2);const responseHash=hash(response.bytes);
    await fs.writeFile('probe-private/direct-post-response.json',response.bytes);
    await store.transact(s=>{assert.equal(s.lease?.runId,runId);const j=s.jobs[job.id];assert.equal(j.status,'pending');assert.equal(j.snapshotId,job.snapshotId);j.status=rows.some(x=>x.error||x.error_code)?'completed_partial':'completed';j.summary={received:rows.length,added:0,candidates:0,noImport:true,diagnosticOnly:true};j.collectionSettlement={version:1,snapshotId:j.snapshotId,returnedRows:rows.length,reservedRows:2,settledAt:new Date().toISOString(),evidence:'direct_url_diagnostic_no_import',responseHash};});
    report.cases=[{case:'direct-post-url',snapshotId:job.snapshotId,received:rows.length,errors:rows.filter(x=>x.error||x.error_code).map(x=>({code:x.error_code,message:x.error})),valid:rows.filter(x=>!x.error&&!x.error_code).map(x=>({url:x.url,postId:x.post_id,publishedAt:x.date_posted,knownPositive:urls.some(u=>u.includes('/posts/'+x.post_id+'/')||u===String(x.url).replace(/\/?$/,'/'))})),responseHash}];break;
   }
   if(n<24)await new Promise(resolve=>setTimeout(resolve,30000));
  }
  const final=await store.read();report.jobs=Object.values(final.jobs).filter(j=>j.operation===operation).map(j=>({id:j.id,status:j.status,snapshotId:j.snapshotId,total:j.total}));report.usage=collectionUsage(final,{now:Date.now(),trial,monthlyLimit:4000});
  assert.equal(hash(Buffer.from(JSON.stringify({posts:final.posts,receipts:final.feedReceipts,queue:final.fbQueue,analyses:final.fbAnalyses}))),beforeFeedHash,'fb_probe_changed_feed_or_delivery');report.feedUnchanged=true;
  report.status=report.cases.length?'diagnostic_completed_no_publication':'diagnostic_pending_or_failed_no_retrigger';

 }
}catch(error){report.failure=/^[a-z0-9_]{1,120}$/.test(error.message??'')?error.message:'fb_date_diagnostic_failed_no_retry';process.exitCode=1;}
finally{if(owned)try{await releaseFacebookLease(store,runId);}catch{report.release='unknown_lease_requires_original_recovery';process.exitCode=1;}sdk.destroy();report.sourceTriggers=sourceTriggers;report.providerReads=providerReads;report.storageCalls=calls;report.uploadedBytes=uploaded;await fs.mkdir('probe-private',{recursive:true});await fs.writeFile('probe-private/facebook-direct-post-diagnostic.json',JSON.stringify(report,null,2));console.log(JSON.stringify({status:report.status,failure:report.failure,sourceTriggers,providerReads,cases:report.cases.map(c=>({case:c.case,received:c.received,valid:c.valid.length,knownPositive:c.valid.filter(r=>r.knownPositive).length,errors:c.errors.length})),discordWrites:0,aiCalls:0}));}
