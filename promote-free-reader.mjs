import {assertQualifiedRecognitionBank} from './recognition-bank-policy.mjs';
import fs from 'node:fs/promises';import assert from 'node:assert/strict';import {createHash} from 'node:crypto';import {promotionSteps} from './promotion-policy.mjs';
const plan=JSON.parse(await fs.readFile('free-reader-release-plan.json','utf8')),env=process.env,rollback=env.PROMOTION_MODE==='rollback';
const before=rollback?plan.after:plan.before,after=rollback?plan.before:plan.after;
assert(['promote','rollback'].includes(env.PROMOTION_MODE));assert.equal(env.GITHUB_REPOSITORY,'smallight0623-design/market-pilot-hourly-runner');assert.equal(createHash('sha256').update(await fs.readFile('hourly-package.zip')).digest('hex'),plan.after);
const github=async path=>{const r=await fetch('https://api.github.com/repos/'+env.GITHUB_REPOSITORY+path,{headers:{authorization:'Bearer '+env.GITHUB_TOKEN,'user-agent':'guarded-parallel-release'},signal:AbortSignal.timeout(15000),redirect:'error'});assert(r.ok,'github_read_failed');return r.json();};
assert(/^\d+$/.test(env.QUALIFICATION_RUN_ID??''),'qualification_required');
const qualification=await github('/actions/runs/'+env.QUALIFICATION_RUN_ID);assert.equal(qualification.status,'completed');assert.equal(qualification.conclusion,'success');assert.equal(qualification.path,'.github/workflows/scrapling-hybrid-verify.yml');assert.equal(qualification.event,'workflow_dispatch');assert.equal(qualification.run_attempt,1);
const source=await github('/contents/download-native-candidate.mjs?ref='+qualification.head_sha);assert(Buffer.from(source.content,'base64').toString().includes("writeFile('hourly-package.zip',await get('"+plan.after+"'))"),'qualification_candidate_mismatch');
const native=await github('/actions/runs/'+plan.nativeQualification);assert.equal(native.status,'completed');assert.equal(native.conclusion,'success');assert.equal(native.path,'.github/workflows/scrapling-native-verify.yml');assert.equal(native.run_attempt,1);
const nativeSource=await github('/contents/download-native-candidate.mjs?ref='+native.head_sha);assert(Buffer.from(nativeSource.content,'base64').toString().includes("writeFile('hourly-package.zip',await get('"+plan.after+"'))"),'native_candidate_mismatch');
assert.equal(env.PAID_8591_ENABLED,'false','paid_collection_must_stay_off');assert.equal(env.FREE_8591_COLLECTION_ENABLED,'false','pilot_must_be_drained');assert.equal(env.FREE_8591_PUBLISH_ENABLED,'false','publishing_must_be_drained');
assert.equal((await github('/actions/workflows/hourly-push.yml')).state,'disabled_manually');
for(const w of ['hourly-push.yml','facebook-resume.yml']){
 const runs=(await github('/actions/workflows/'+w+'/runs?per_page=100')).workflow_runs;assert(runs.every(r=>r.status==='completed'),'active_tracking_run');
}
const {R2Transport}=await import('./app/cloud-state/r2-transport.mjs'),{ObjectSnapshotStore}=await import('./app/cloud-state/object-store.mjs'),{digest}=await import('./app/cloud-state/storage.mjs'),{readVersion,rebindRelease}=await import('./app/configuration/versions.mjs');
const t=new R2Transport({endpoint:env.R2_ENDPOINT,bucket:'market-pilot-state-trial',prefix:'i015-trial/hourly-live-v1',accessKeyId:env.R2_ACCESS_KEY_ID,secretAccessKey:env.R2_SECRET_ACCESS_KEY},{maxRequests:1000,maxUploadBytes:160*1024*1024});
try{
 const store=new ObjectSnapshotStore(t,{compressSnapshots:true,cacheSnapshots:true,maxBlobCacheBytes:16*1024*1024}),state=await store.read(),op=state.data.metadata.hourly,configStore={get:(k,m)=>t.getConfig(k,m),putIf:(k,b,c)=>t.putConfig(k,b,c)},config=await readVersion(configStore);
 assert(!state.data.metadata.gifts?.lease,'gift_lease_active');assert(!op.collectionLease,'collector_lease_active');
 let recognitionManifest=null;if(plan.requireRecognitionBankIdentity&&!rollback)recognitionManifest=JSON.parse(await fs.readFile('app/recognition/learned-assets.json'));assertQualifiedRecognitionBank(config,recognitionManifest,{required:plan.requireRecognitionBankIdentity===true,rollback});
 const steps=promotionSteps({before,after,publisher:op.publisherReleaseHash,configuration:config.version.releaseHash,lease:op.lease,collectionLease:op.collectionLease,enabled:op.enabled}),documents=config.version.documentHash;
 // Both existing immutable snapshots/config revisions and approved packages remain
 // available. No business object, provider intent or delivery receipt is reset.
 if(steps.rebindConfiguration)await rebindRelease(configStore,{expectedOldRelease:before,newRelease:after,expectedHeadHash:config.head.hash});
 const checked=await readVersion(configStore,{expectedReleaseHash:after});assert.equal(checked.version.documentHash,documents);
 if(steps.rebindPublisher)await store.transact(data=>{assert.equal(digest(data),digest(state.data),'state_changed');assert(!data.metadata.gifts?.lease);assert(!data.metadata.hourly.collectionLease);data.metadata.hourly.publisherReleaseHash=after;},{expectedRevision:state.revision});
 const verified=await store.read(),expected=structuredClone(state.data);expected.metadata.hourly.publisherReleaseHash=after;assert.equal(digest(verified.data),digest(expected),'non_release_data_changed');
 console.log(JSON.stringify({status:'release_bindings_confirmed',releaseHash:after,documentHash:documents,onlyPublisherReleaseChanged:true,configurationRevision:checked.version.revision,gitHubPinRequiresFinalSwitch:true}));
}finally{t.close();}
