import fs from 'node:fs/promises';import assert from 'node:assert/strict';import {createHash} from 'node:crypto';
import {R2Transport} from './app/cloud-state/r2-transport.mjs';
import {ObjectSnapshotStore} from './app/cloud-state/object-store.mjs';
import {readVersion,rebindRelease,hash} from './app/configuration/versions.mjs';
import {recoverSourceIdentity} from './app/source-identity-recovery.mjs';
const env=process.env,plan=JSON.parse(await fs.readFile('identity-plan.json')),sha=b=>createHash('sha256').update(b).digest('hex');
assert.equal(env.GITHUB_REPOSITORY,'smallight0623-design/market-pilot-hourly-runner');
assert.equal(sha(await fs.readFile('hourly-package.zip')),plan.after);
const promote=env.RELEASE_MODE==='promote',projectionOnly=env.RELEASE_MODE==='projection';assert(promote||projectionOnly||env.RELEASE_MODE==='check');
const github=async path=>{const r=await fetch('https://api.github.com/repos/'+env.GITHUB_REPOSITORY+path,{headers:{Authorization:'Bearer '+env.GITHUB_TOKEN,'User-Agent':'sales-evidence'},signal:AbortSignal.timeout(20000)});assert(r.ok);return r.json();};
if(promote){assert.equal((await github('/actions/workflows/hourly-push.yml')).state,'disabled_manually');for(const w of ['hourly-push.yml','facebook-resume.yml'])assert(!(await github('/actions/workflows/'+w+'/runs?per_page=5')).workflow_runs.some(r=>r.status!=='completed'));}
const t=new R2Transport({endpoint:env.R2_ENDPOINT,bucket:'market-pilot-state-trial',prefix:'i015-trial/hourly-live-v1',accessKeyId:env.R2_ACCESS_KEY_ID,secretAccessKey:env.R2_SECRET_ACCESS_KEY},{maxRequests:1200,maxUploadBytes:200*1024*1024});
try{
 const configStore={get:(k,m)=>t.getConfig(k,m),putIf:(k,b,c)=>t.putConfig(k,b,c)};
 let config=await readVersion(configStore);assert.equal(config.version.documentHash,plan.documentHash);assert([plan.before,plan.after].includes(config.version.releaseHash));
 const store=new ObjectSnapshotStore(t,{compressSnapshots:true,cacheSnapshots:true}),before=await store.read(),op=before.data.metadata.hourly;
 assert([plan.before,plan.after].includes(op.publisherReleaseHash));if(promote)assert.equal(op.lease,null);
 if(!projectionOnly){
 const b=await store.getBlob(plan.proofHash);assert.equal(sha(b),plan.proofHash);const proofs=JSON.parse(b);assert.equal(proofs.length,23);
 const updates=[];
 for(const proof of proofs){
  const row=op.records[proof.id];assert.equal(row?.contentHash,proof.sourceContentHash);
  const body=await store.getBlob(proof.evidenceHash);assert.equal(sha(body),proof.evidenceHash);const saved=JSON.parse(body);
  const identity=await recoverSourceIdentity(row,{id:row.id,at:proof.identity.observedAt,evidenceHash:proof.evidenceHash},saved);
  for(const k of ['sellerId','serverLabel','sourceReferenceId','htmlSha256','observedAt'])assert.equal(identity[k],proof.identity[k]);
  updates.push({id:row.id,identity});
 }
 if(promote){
  const oldDocument=hash(config.version.documents);
  if(config.version.releaseHash===plan.before)await rebindRelease(configStore,{expectedOldRelease:plan.before,newRelease:plan.after,expectedHeadHash:config.head.hash});
  config=await readVersion(configStore);assert.equal(hash(config.version.documents),oldDocument);assert.equal(config.version.releaseHash,plan.after);
  await store.transact(data=>{assert.equal(hash(data),hash(before.data));const o=data.metadata.hourly;o.publisherReleaseHash=plan.after;for(const u of updates){const row=o.records[u.id];row.sourceIdentity=u.identity;row.sellerId=u.identity.sellerId;row.serverLabel=u.identity.serverLabel;}},{expectedRevision:before.revision});
  const checked=(await store.read()).data.metadata.hourly;
  for(const u of updates){const {sourceIdentity,sellerId,serverLabel,...after}=checked.records[u.id],{sourceIdentity:a,sellerId:b,serverLabel:c,...original}=op.records[u.id];assert.deepEqual(after,original);assert.deepEqual(sourceIdentity,u.identity);}
 }
 const receipt={status:promote?'promoted':'qualified',release:plan.after,backfilled:updates.length,documentHash:config.version.documentHash,sourceCalls:0,modelCalls:0,newCards:0};
 await fs.writeFile('sales-evidence-receipt.json',JSON.stringify(receipt));console.log(JSON.stringify(receipt));
 }
 if(promote||projectionOnly){
  assert.equal(config.version.releaseHash,plan.after);
  const {applyRunConfig}=await import('./app/configuration/runner-config.mjs');await applyRunConfig({transport:configStore,root:'./app',releaseHash:plan.after});
  const {publishProjection}=await import('./app/console-projection.mjs');const old=await t.getProjection('console-projection-v1/body.json',4*1024*1024),aiAvailable=old&&JSON.parse(old.bytes).capabilities?.ai===true;
  const projection=await publishProjection({store,transport:t,env:{...env,RELAYROUTER_API_KEY:aiAvailable?'available':undefined}});
  console.log(JSON.stringify({status:'projection_refreshed',projection}));
  if(projectionOnly)await fs.writeFile('sales-evidence-receipt.json',JSON.stringify({status:'projection_refreshed',projection}));
 }
}finally{t.close();}
