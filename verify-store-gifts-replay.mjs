import fs from 'node:fs/promises';import assert from 'node:assert/strict';import {createHash} from 'node:crypto';
import {S3Client,GetObjectCommand} from '@aws-sdk/client-s3';
import {readRecognitionCheckpoint,saveRecognitionCheckpoint,validateCheckpointImages} from './app/hourly/recognition-checkpoint.mjs';
import {prepareLocalAnalysis,createHourlyAdapter} from './app/hourly/live.mjs';
import {loadWorkerConfig} from './app/cloud-state/worker-config.mjs';
import {prepareLocalAnalysis as baselineDraft} from './baseline-app/hourly/live.mjs';
import {snapshotFromCapture} from './app/cloud-state/observed-input.mjs';import {rowFromSnapshot} from './app/cloud-state/worker.mjs';import {preservePreparedDetail} from './app/hourly/local-source.mjs';
import {operational} from './app/hourly/policy.mjs';import {digest} from './app/cloud-state/storage.mjs';import {validateModel,calculatePricing} from './app/pricing-model.mjs';import {buildPricingInventory} from './app/pricing-inventory.mjs';
const e=process.env,s=new S3Client({endpoint:e.R2_ENDPOINT,region:'auto',forcePathStyle:true,maxAttempts:1,credentials:{accessKeyId:e.R2_ACCESS_KEY_ID,secretAccessKey:e.R2_SECRET_ACCESS_KEY}}),sha=b=>createHash('sha256').update(b).digest('hex');
try{
 const get=async(key,h)=>{const r=await s.send(new GetObjectCommand({Bucket:'market-pilot-state-trial',Key:key}));const b=Buffer.from(await r.Body.transformToByteArray());assert.equal(sha(b),h);return b;};
 const fixtureHash='71003a3c27ae31a0e4c8881602ff19376723e8b7e6e5f0d2f42f20719d723110',f=JSON.parse(await get('diagnostics/recognition-checkpoint-20261219/'+fixtureHash+'.json',fixtureHash)),blobs=new Map(),originals=[];
 for(const i of f.hydrated.images){const b=await get('i015-trial/hourly-live-v1/blobs/'+i.sha256+'.blob',i.sha256);blobs.set(i.sha256,b);originals.push({bytes:b});}
 f.hydrated.totalBytes=originals.reduce((n,i)=>n+i.bytes.length,0);assert.equal(originals.length,20);
 const plan=JSON.parse(await fs.readFile('store-gifts-delta-plan.json')),context={release:plan.after,library:digest(f.library),pricing:digest(f.pricing)},now=Date.parse(f.entry.capture.observedAt)+60000,state={metadata:{}};
 const op=operational(state);op.lease={runId:'replay',expiresAt:new Date(now+3600000).toISOString()};op.candidates[f.entry.row.id]={id:f.entry.row.id,status:'ready',prepared:structuredClone(f.entry)};
 const store={async getBlob(h){assert(blobs.has(h));return blobs.get(h);},async putBlob(b){const h=sha(b);blobs.set(h,b);return{hash:h,bytes:b.length};},async transact(fn){const next=structuredClone(state),result=fn(next);Object.assign(state,next);return{result};}};
 const row=preservePreparedDetail({...f.entry.row,...rowFromSnapshot(snapshotFromCapture(f.entry.capture,f.hydrated.images,{now}))},f.entry),before=baselineDraft(row,f.hydrated.images,f.adopted,f.library);assert.equal(before.route,'local');
 assert.equal(await saveRecognitionCheckpoint(store,f.entry,context,f.hydrated,f.adopted,'replay',{clock:()=>now}),true);
 for(let cycle=0;cycle<4;cycle++){
  const resumed=structuredClone(state.metadata.hourly.candidates[f.entry.row.id].prepared),restored=await readRecognitionCheckpoint(store,resumed,context,{now:now+1000});validateCheckpointImages(restored,originals);
  assert.deepEqual(restored.adopted,f.adopted);assert.deepEqual(prepareLocalAnalysis(row,restored.hydrated.images,restored.adopted,f.library),before);
 }
 const pricing=validateModel(f.pricing.model,f.pricing.tiers),actual=calculatePricing(buildPricingInventory(f.actualRow),pricing),expected=calculatePricing(buildPricingInventory(before.row),pricing);assert.deepEqual(expected,actual);
 // Match normal runtime configuration installation in this disposable checkout.
 for(const [file,language,value]of [['計價模型.md','pricing-model',f.pricing.model],['造型級別.md','skin-tiers',f.pricing.tiers]]){const p='app/'+file,text=await fs.readFile(p,'utf8'),re=new RegExp('```'+language+'\\s*\\r?\\n([\\s\\S]*?)\\r?\\n```','g');assert.equal([...text.matchAll(re)].length,1);await fs.writeFile(p,text.replace(re,'```'+language+'\n'+JSON.stringify(value)+'\n```'));}
 await fs.writeFile('app/I015-統一資源庫/資源庫匯出.json',JSON.stringify(f.library));
 const cfg=loadWorkerConfig('gpt-4.1'),adapterContext={release:plan.after,config:cfg.context,library:cfg.resourceLibraryHash,selective:'v1',routing:null,currency:'v1'};
 // Freeze only this disposable offline replay clock at the original observation; production freshness rules remain unchanged.
 const actualDateNow=Date.now;Date.now=()=>now;
 state.metadata.hourly.lease={runId:'adapter-cache-replay',expiresAt:new Date(now+600000).toISOString()};
 await saveRecognitionCheckpoint(store,f.entry,adapterContext,f.hydrated,f.adopted,'adapter-cache-replay');
 store.read=async({select}={})=>({revision:1,data:select?select(state):structuredClone(state)});
 let networkCalls=0;const adapter=await createHourlyAdapter({store,env:{DETAIL_PROVIDER:'scrapling',ADOPTED_RECOGNITION:'v1',SELECTIVE_LOCAL_ANALYSIS:'v1',LOCAL_CURRENCY_AUTHORITY:'v1',APPROVED_PACKAGE_SHA:plan.after},runId:'adapter-cache-replay',scheduledFor:new Date(Math.floor(Date.now()/3600000)*3600000).toISOString(),workRole:'analyze',fetcher:async()=>{networkCalls++;throw Error('unexpected_source_or_provider_request');},browserFactory:async()=>({newContext:async()=>({newPage:async()=>({close:async()=>{}})}),close:async()=>{}})});
 try{const prepared=await adapter.prepareAnalysis(structuredClone(f.entry),'adapter-cache-replay');assert.equal(prepared.analysisMode,'local');assert.deepEqual(prepared.localRow.analysis.currencyPattern,f.adopted);assert.deepEqual(calculatePricing(buildPricingInventory(prepared.localRow),pricing),actual);assert.equal(networkCalls,0);}finally{await adapter.close();Date.now=actualDateNow;}
 const report={status:'verified',candidate:plan.after,fixtureHash,replayClockAt:new Date(now).toISOString(),clockControlled:true,images:20,resumeCycles:4,defaultAdapterResumeVerified:true,recognitionResultsExact:true,localDraftExact:true,valuationExact:true,estimateTwd:actual.estimateTwd,checkpointBytes:f.entry.recognitionCheckpoint.bytes,maxRssKiB:process.resourceUsage().maxRSS,recognitionCallsOnResume:0,sourceCalls:0,paidRequests:0,aiCalls:0,discordCalls:0,productionWrites:0};assert(report.maxRssKiB<3*1024*1024);await fs.mkdir('probe-private',{recursive:true});await fs.writeFile('probe-private/recognition-checkpoint.private.json',JSON.stringify(report));console.log(JSON.stringify(report));
}finally{s.destroy();}
