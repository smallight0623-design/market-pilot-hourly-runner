import fs from 'node:fs/promises';import assert from 'node:assert/strict';import {createHash} from 'node:crypto';import {promotionSteps} from './promotion-policy.mjs';import {assertStartupHandoffQualification} from './startup-handoff-promotion-policy.mjs';
import {S3Client,GetObjectCommand} from '@aws-sdk/client-s3';
const e=process.env,p=JSON.parse(await fs.readFile('startup-handoff-delta-plan.json')),rollback=e.PROMOTION_MODE==='rollback';assert(['promote','rollback'].includes(e.PROMOTION_MODE));assert.equal(e.GITHUB_REPOSITORY,'smallight0623-design/market-pilot-hourly-runner');
for(const k of ['PAID_8591_ENABLED','PAID_FB_COLLECTION_ENABLED','FREE_8591_COLLECTION_ENABLED','FREE_8591_PUBLISH_ENABLED','FREE_GIFTS_ENABLED'])assert.equal(e[k],'false',k);
const sha=b=>createHash('sha256').update(b).digest('hex');assert.equal(sha(await fs.readFile('hourly-package.zip')),p.after);
async function github(path){const r=await fetch('https://api.github.com/repos/'+e.GITHUB_REPOSITORY+path,{headers:{authorization:'Bearer '+e.GITHUB_TOKEN,'user-agent':'guarded-ocean-review'},signal:AbortSignal.timeout(15000)});assert(r.ok,'github_read_failed');return r.json();}
assert.equal(e.QUALIFICATION_RUN_ID,p.qualificationRun);const q=await github('/actions/runs/'+p.qualificationRun);assert.equal(q.status,'completed');assert.equal(q.conclusion,'success');assert.equal(q.run_attempt,1);assert.equal(q.path,'.github/workflows/verify-startup-handoff.yml');assert.equal(q.event,'workflow_dispatch');
const qualifiedPlan=JSON.parse(Buffer.from((await github('/contents/startup-handoff-delta-plan.json?ref='+q.head_sha)).content,'base64').toString());for(const k of ['before','after','delta','activeBank','allowedChanges'])assert.deepEqual(p[k],qualifiedPlan[k]);
assert.equal((await github('/actions/workflows/hourly-push.yml')).state,'disabled_manually');
for(const id of [p.runtimeColdRun,p.runtimeWarmRun]){const r=await github('/actions/runs/'+id);assert.equal(r.status,'completed');assert.equal(r.conclusion,'success');assert.equal(r.run_attempt,1);assert.equal(r.path,'.github/workflows/verify-runtime-cache.yml');assert.equal(r.head_sha,p.runtimeHeadSha);}
for(const[n,h]of Object.entries(p.runtimeFiles)){const remote=await github('/contents/'+n+'?ref='+p.runtimeHeadSha);assert.equal(sha(Buffer.from(remote.content,'base64')),h);assert.equal(sha(Buffer.from((await fs.readFile(n,'utf8')).replaceAll('\r\n','\n'))),h);}
const workflowHash=sha(Buffer.from((await fs.readFile('.github/workflows/hourly-push.yml','utf8')).replaceAll('\r\n','\n')));assert([p.originalWorkflowHash,p.candidateWorkflowHash].includes(workflowHash),'unqualified_runtime_workflow');
for(const w of ['hourly-push.yml','facebook-resume.yml','free-analysis-canary.yml'])assert((await github('/actions/workflows/'+w+'/runs?per_page=100')).workflow_runs.every(r=>r.status==='completed'),'formal_work_active');
const s=new S3Client({endpoint:e.R2_ENDPOINT,region:'auto',forcePathStyle:true,maxAttempts:1,credentials:{accessKeyId:e.R2_ACCESS_KEY_ID,secretAccessKey:e.R2_SECRET_ACCESS_KEY}});
try{
 assert(/^[a-f0-9]{64}$/.test(p.qualificationReportHash)&&p.qualificationReportHash!=='0'.repeat(64));
 const r=await s.send(new GetObjectCommand({Bucket:'market-pilot-state-trial',Key:'diagnostics/scrapling-20261217/'+p.qualificationReportHash+'.blob'}));assert(r.ContentLength<=1024*1024);const b=Buffer.from(await r.Body.transformToByteArray());assert.equal(sha(b),p.qualificationReportHash);const proof=JSON.parse(b);assertStartupHandoffQualification(p,proof);
 const control=JSON.parse(await(await s.send(new GetObjectCommand({Bucket:'market-pilot-state-trial',Key:'i015-trial/hourly-live-v1/console-monitor-v1/current.json'}))).Body.transformToString());assert.equal(control.paused,false);assert.equal(control.projects['aov-8591'],true);assert.equal(control.projects['facebook-feed'],true);
}finally{s.destroy();}
const {R2Transport}=await import('./app/cloud-state/r2-transport.mjs'),{ObjectSnapshotStore}=await import('./app/cloud-state/object-store.mjs'),{digest}=await import('./app/cloud-state/storage.mjs'),{readVersion,rebindRelease}=await import('./app/configuration/versions.mjs');
const t=new R2Transport({endpoint:e.R2_ENDPOINT,bucket:'market-pilot-state-trial',prefix:'i015-trial/hourly-live-v1',accessKeyId:e.R2_ACCESS_KEY_ID,secretAccessKey:e.R2_SECRET_ACCESS_KEY},{maxRequests:1000,maxUploadBytes:160*1024*1024});
try{
 const store=new ObjectSnapshotStore(t,{compressSnapshots:true,cacheSnapshots:true,maxBlobCacheBytes:16*1024*1024}),state=await store.read(),o=state.data.metadata.hourly,cstore={get:(k,m)=>t.getConfig(k,m),putIf:(k,b,c)=>t.putConfig(k,b,c)},config=await readVersion(cstore);
 assert(!state.data.metadata.gifts?.lease);assert.deepEqual(config.version.documents.library.catalog.featureBank,p.activeBank);const doc=config.version.documentHash;
 const before=rollback?p.after:p.before,after=rollback?p.before:p.after,steps=promotionSteps({before,after,publisher:o.publisherReleaseHash,configuration:config.version.releaseHash,lease:o.lease,collectionLease:o.collectionLease,enabled:o.enabled});
 if(steps.rebindConfiguration)await rebindRelease(cstore,{expectedOldRelease:before,newRelease:after,expectedHeadHash:config.head.hash});
 const checked=await readVersion(cstore,{expectedReleaseHash:after});assert.equal(checked.version.documentHash,doc);
 if(steps.rebindPublisher)await store.transact(data=>{assert.equal(digest(data),digest(state.data));assert(!data.metadata.gifts?.lease);assert(!data.metadata.hourly.collectionLease);data.metadata.hourly.publisherReleaseHash=after;},{expectedRevision:state.revision});
 const verified=await store.read(),expected=structuredClone(state.data);expected.metadata.hourly.publisherReleaseHash=after;assert.equal(digest(verified.data),digest(expected));
 console.log(JSON.stringify({status:'free_retry_release_bindings_confirmed',release:after,configurationRevision:checked.version.revision,documentHash:doc,allBusinessDataPreserved:true,pinSwitchRequired:true}));
}finally{t.close();}
