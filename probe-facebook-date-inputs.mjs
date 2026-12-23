import fs from 'node:fs/promises';import assert from 'node:assert/strict';import {createHash} from 'node:crypto';
import {S3Client,GetObjectCommand,PutObjectCommand} from '@aws-sdk/client-s3';import {downloadBundle} from './bootstrap.mjs';
import {openFacebookStore,acquireFacebookLease,releaseFacebookLease} from './app/facebook/cas-store.mjs';import {client} from './app/facebook/collector.mjs';import {collectionCapacity,collectionUsage} from './app/facebook/collection-accounting.mjs';import {trialPolicy} from './app/facebook/trial-policy.mjs';
import {dateProbeOperation,sourceJobId,makeDateProbePlan,beginDateProbe,reserveDateProbeCase,settleDateProbeCase} from './fb-date-probe-policy.mjs';
const e=process.env,mode=e.FB_DATE_PROBE_MODE;assert(['start','resume'].includes(mode));assert.equal(e.GITHUB_RUN_ATTEMPT,'1');assert.equal(e.PAID_8591_ENABLED,'false');assert.equal(e.PAID_FB_COLLECTION_ENABLED,'true');assert.equal(e.FB_APPROVED_PACKAGE_SHA,'204309eda28c21809936f1b86ddd6707ce1ceb0f56a23e3035d8271f75cd60ca');
assert.deepEqual(JSON.parse(e.FB_COLLECTION_LIMITS),{version:1,maxPostsPerRun:20,monthlyReservedRecords:4000});for(const k of ['RELAYROUTER_API_KEY','SCRAPPEY_API_KEY','DISCORD_ROUTING_KEY'])assert(!e[k],'fb_probe_unneeded_credentials');
const trial=trialPolicy(JSON.parse(e.FB_OBSERVATION_TRIAL),Date.now());assert(trial.active);const budget={trial,monthlyReservedRecords:4000},capacity=s=>collectionCapacity(s,budget,Date.now());
const sdk=new S3Client({endpoint:e.R2_ENDPOINT,region:'auto',forcePathStyle:true,maxAttempts:1,credentials:{accessKeyId:e.R2_ACCESS_KEY_ID,secretAccessKey:e.R2_SECRET_ACCESS_KEY}}),prefix='i015-trial/hourly-live-v1/',runId='fb-dateprobe-'+e.GITHUB_RUN_ID,hash=b=>createHash('sha256').update(b).digest('hex');let calls=0,uploaded=0,providerReads=0,sourceTriggers=0,store,owned=false;
const report={at:new Date().toISOString(),operation:dateProbeOperation,runId,mode,status:'failed',failure:null,cases:[],diagnosticPostsImported:0,discordWrites:0,aiCalls:0,billingPlanChanges:0};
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
  owned=true;const initialOp=initial.fbDateProbeOperations?.[dateProbeOperation];
  if(mode==='start'){
   assert(!initialOp,'fb_probe_operation_already_started');const plan=makeDateProbePlan(initial.jobs[sourceJobId]);await store.transact(s=>beginDateProbe(s,plan,{runId,now:Date.now(),capacity}));report.plan=plan;
  }else assert(initialOp,'fb_probe_operation_not_started');
  const bodies=new Map(),api=client({token:e.BRIGHTDATA_API_KEY,fetcher:async(url,options)=>{assert(new URL(url).origin==='https://api.brightdata.com');if(options?.method==='POST')sourceTriggers++;else assert(++providerReads<=100);const response=await fetch(url,options);const m=/\/snapshot\/(sd?_[A-Za-z0-9]+)\?/.exec(url);if(m&&response.ok){assert(Number(response.headers.get('content-length')??0)<=5*1024*1024);const bytes=Buffer.from(await response.clone().arrayBuffer());assert(bytes.length<=5*1024*1024);bodies.set(m[1],bytes);}return response;}});
  if(mode==='start')for(const name of ['iso','calendar','blank']){
   assert(sourceTriggers<3&&await allowed(),'fb_probe_monitor_or_request_budget');
   const j=(await store.transact(s=>reserveDateProbeCase(s,name,{runId,now:Date.now(),capacity}))).result;let snapshot;
   try{snapshot=(await api.trigger(j)).snapshot_id;assert(/^sd?_[A-Za-z0-9]{8,80}$/.test(snapshot??''));}catch(error){await store.transact(s=>{s.jobs[j.id].status='unknown';s.jobs[j.id].errorCode='diagnostic_trigger_unknown_no_retry';});throw Error('fb_probe_trigger_unknown_no_retry');}
   await store.transact(s=>{assert.equal(s.lease?.runId,runId);assert.equal(s.jobs[j.id].status,'starting');s.jobs[j.id].snapshotId=snapshot;s.jobs[j.id].status='pending';});
  }
  const deadline=Date.now()+12*60000;
  for(let round=0;round<25&&Date.now()<deadline;round++){
   const state=await store.read(),op=state.fbDateProbeOperations[dateProbeOperation],pending=Object.values(op.jobs).map(id=>state.jobs[id]).filter(j=>j.status==='pending');if(!pending.length)break;
   if(!await allowed()){report.status='paused_pending_no_retrigger';break;}
   for(const j of pending){
    const progress=await api.progress(j.snapshotId);if(progress.snapshot_id)assert.equal(progress.snapshot_id,j.snapshotId);
    if(progress.status==='failed'){await store.transact(s=>{s.jobs[j.id].status='failed';s.jobs[j.id].errorCode='provider_diagnostic_failed_reservation_retained';});continue;}
    if(progress.status!=='ready')continue;
    const rows=await api.download(j.snapshotId);assert(Array.isArray(rows)&&rows.length<=j.total);const bytes=bodies.get(j.snapshotId);assert(bytes);const responseHash=hash(bytes);
    await fs.writeFile('probe-private/date-'+j.case+'-'+j.snapshotId+'.json',bytes);
    await store.transact(s=>settleDateProbeCase(s,j.id,{runId,now:Date.now(),snapshotId:j.snapshotId,rows,responseHash}));
    report.cases.push({case:j.case,snapshotId:j.snapshotId,received:rows.length,errors:rows.filter(r=>r.error||r.error_code).map(r=>({code:r.error_code,message:r.error,input:r.input})),valid:rows.filter(r=>!r.error&&!r.error_code).map(r=>({url:r.url,postId:r.post_id,publishedAt:r.date_posted,input:r.input,knownPositive:op.plan.targetPostIds.some(id=>String(r.post_id)===id||String(r.url??'').includes('/posts/'+id))})),responseHash});
   }
   const after=await store.read();if(!Object.values(after.fbDateProbeOperations[dateProbeOperation].jobs).some(id=>after.jobs[id].status==='pending'))break;
   if(round<24&&Date.now()+30000<deadline)await new Promise(resolve=>setTimeout(resolve,30000));
  }
  const final=await store.read(),op=final.fbDateProbeOperations[dateProbeOperation];report.jobs=Object.values(op.jobs).map(id=>{const j=final.jobs[id];return{id,status:j.status,case:j.case,snapshotId:j.snapshotId,total:j.total,responseHash:j.diagnosticResponseHash};});report.usage=collectionUsage(final,{now:Date.now(),trial,monthlyLimit:4000});
  assert.equal(hash(Buffer.from(JSON.stringify({posts:final.posts,receipts:final.feedReceipts,queue:final.fbQueue,analyses:final.fbAnalyses}))),beforeFeedHash,'fb_probe_changed_feed_or_delivery');
  report.feedUnchanged=true;report.status=report.jobs.every(j=>['completed','completed_partial'].includes(j.status))?'diagnostic_completed_no_publication':report.jobs.some(j=>['starting','unknown','failed'].includes(j.status))?'diagnostic_requires_review_no_retrigger':'diagnostic_pending_resume_reads_only';
 }
}catch(error){report.failure=/^[a-z0-9_]{1,120}$/.test(error.message??'')?error.message:'fb_date_diagnostic_failed_no_retry';process.exitCode=1;}
finally{if(owned)try{await releaseFacebookLease(store,runId);}catch{report.release='unknown_lease_requires_original_recovery';process.exitCode=1;}sdk.destroy();report.sourceTriggers=sourceTriggers;report.providerReads=providerReads;report.storageCalls=calls;report.uploadedBytes=uploaded;await fs.mkdir('probe-private',{recursive:true});await fs.writeFile('probe-private/facebook-date-diagnostic.json',JSON.stringify(report,null,2));console.log(JSON.stringify({status:report.status,failure:report.failure,sourceTriggers,providerReads,cases:report.cases.map(c=>({case:c.case,received:c.received,valid:c.valid.length,knownPositive:c.valid.filter(r=>r.knownPositive).length,errors:c.errors.length})),discordWrites:0,aiCalls:0}));}
