import fs from 'node:fs/promises';import assert from 'node:assert/strict';import {createHash} from 'node:crypto';import {promotionSteps} from './promotion-policy.mjs';
const before='f5ad89be1f47b9c0081bf55277ed340bc318f6caab5b39f419c0541bc79d78ec',after='5d03f19fe11f78724448ddf25ee8878a4cc7b4c02453e1c3d7ba69c455b3070d',env=process.env;
assert.equal(env.GITHUB_REPOSITORY,'smallight0623-design/market-pilot-hourly-runner');assert.equal(createHash('sha256').update(await fs.readFile('hourly-package.zip')).digest('hex'),after);
const github=async path=>{const r=await fetch('https://api.github.com/repos/'+env.GITHUB_REPOSITORY+path,{headers:{authorization:'Bearer '+env.GITHUB_TOKEN,'user-agent':'guarded-alert-release'},signal:AbortSignal.timeout(15000),redirect:'error'});assert(r.ok,'github_read_failed');return r.json();};
assert.equal((await github('/actions/runs/46795247364')).conclusion,'success');assert.equal((await github('/actions/workflows/hourly-push.yml')).state,'disabled_manually');
for(const w of ['hourly-push.yml','facebook-resume.yml'])assert(!(await github('/actions/workflows/'+w+'/runs?per_page=8')).workflow_runs.some(r=>r.status!=='completed'),'active_tracking_run');
const {R2Transport}=await import('./app/cloud-state/r2-transport.mjs'),{ObjectSnapshotStore}=await import('./app/cloud-state/object-store.mjs'),{digest}=await import('./app/cloud-state/storage.mjs'),{readVersion,rebindRelease}=await import('./app/configuration/versions.mjs');
const t=new R2Transport({endpoint:env.R2_ENDPOINT,bucket:'market-pilot-state-trial',prefix:'i015-trial/hourly-live-v1',accessKeyId:env.R2_ACCESS_KEY_ID,secretAccessKey:env.R2_SECRET_ACCESS_KEY},{maxRequests:1000,maxUploadBytes:160*1024*1024});
try{
 const store=new ObjectSnapshotStore(t,{compressSnapshots:true,cacheSnapshots:true,reuseBlobs:true}),state=await store.read(),op=state.data.metadata.hourly,configStore={get:(k,m)=>t.getConfig(k,m),putIf:(k,b,c)=>t.putConfig(k,b,c)},config=await readVersion(configStore);
 const plan=promotionSteps({before,after,publisher:op.publisherReleaseHash,configuration:config.version.releaseHash,lease:op.lease,enabled:op.enabled}),documents=config.version.documentHash;
 if(plan.rebindConfiguration)await rebindRelease(configStore,{expectedOldRelease:before,newRelease:after,expectedHeadHash:config.head.hash});
 const checkedConfig=await readVersion(configStore,{expectedReleaseHash:after});assert.equal(checkedConfig.version.documentHash,documents);
 if(plan.rebindPublisher)await store.transact(data=>{assert.equal(digest(data),digest(state.data),'state_changed');data.metadata.hourly.publisherReleaseHash=after;},{expectedRevision:state.revision});
 const verified=await new ObjectSnapshotStore(t,{compressSnapshots:true,cacheSnapshots:true}).read();const expected=structuredClone(state.data);expected.metadata.hourly.publisherReleaseHash=after;assert.equal(digest(verified.data),digest(expected),'non_release_data_changed');
 console.log(JSON.stringify({status:'release_bindings_confirmed',releaseHash:after,documentHash:documents,onlyPublisherReleaseChanged:true,configurationRevision:checkedConfig.version.revision,gitHubPinRequiresFinalSwitch:true}));
}finally{t.close();}
