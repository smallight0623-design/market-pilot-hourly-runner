import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import path from 'node:path';
import {R2Transport} from './app/cloud-state/r2-transport.mjs';
import {ObjectSnapshotStore} from './app/cloud-state/object-store.mjs';
import {digest} from './app/cloud-state/storage.mjs';
import {readRemotePublicationPlan,executeRemotePublicationTask} from './app/hourly/remote-publication-worker.mjs';
import {remotePublicationClaimsCurrent} from './app/hourly/remote-publication-pool.mjs';
import {readVersion} from './app/configuration/versions.mjs';
import {applyRunConfig} from './app/configuration/runner-config.mjs';
import {installCatalogBank} from './app/catalog/runtime.mjs';
import {loadWorkerConfig} from './app/cloud-state/worker-config.mjs';
import {loadDeliveryRoutes} from './app/discord-routing/runtime.mjs';
import {controlGate} from './app/monitor-control.mjs';

const env=process.env,host=Number(env.REMOTE_HOST),planHash=env.REMOTE_PLAN_HASH,root=path.resolve('app');
assert.equal(env.GITHUB_REPOSITORY,'smallight0623-design/market-pilot-hourly-runner');
assert.equal(env.GITHUB_REF,'refs/heads/main');
assert.equal(env.GITHUB_RUN_ATTEMPT,'1');
assert(Number.isInteger(host)&&host>=0&&host<10&&/^[a-f0-9]{64}$/.test(planHash));
assert.equal(digest(await readFile('hourly-package.zip')),env.APPROVED_PACKAGE_SHA);
const transport=new R2Transport({endpoint:env.R2_ENDPOINT,bucket:'market-pilot-state-trial',prefix:'i015-trial/hourly-live-v1',accessKeyId:env.R2_ACCESS_KEY_ID,secretAccessKey:env.R2_SECRET_ACCESS_KEY},{maxRequests:400,maxUploadBytes:70*1024*1024});
const store=new ObjectSnapshotStore(transport,{reuseBlobs:true}),configTransport={get:(key,max)=>transport.getConfig(key,max)};
const monitor=controlGate({get:(key,max)=>transport.getControl(key,max)},'aov-8591');
try{
  const plan=await readRemotePublicationPlan(store,planHash);
  assert.equal(plan.release,env.APPROVED_PACKAGE_SHA);assert(host<plan.hosts);
  const tasks=plan.tasks.filter((_,index)=>index%plan.hosts===host);
  assert(tasks.length>0&&tasks.length<=2);
  const current=async(p,task)=>await monitor()&&await remotePublicationClaimsCurrent(transport,p,planHash,task)&&
    (await readVersion(configTransport,{expectedReleaseHash:p.release}))?.head.hash===p.configHash;
  assert(await current(plan,tasks[0]),'remote_publication_claim_not_current');
  await loadDeliveryRoutes({get:(key,max)=>transport.getDiscord(key,max)},env);
  const active=await readVersion(configTransport,{expectedReleaseHash:plan.release});
  const installed=await applyRunConfig({transport:configTransport,root,releaseHash:plan.release});
  assert.equal(installed.configHash,plan.configHash);
  await installCatalogBank(active.version.documents.library,{get:(key,max)=>transport.getCatalog(key,max)});
  const hourly=JSON.parse(await readFile(path.join(root,'hourly/config.json'),'utf8'));
  const config=loadWorkerConfig(hourly.model,{statisticsPolicy:env.AI_STATISTICS_POLICY??null});
  const startedAt=Date.now(),results=[];
  for(const task of tasks){
    if(!await current(plan,task))break;
    const result=await executeRemotePublicationTask({store,planHash,plan,task,env,config,current});
    results.push(result);
  }
  console.log(JSON.stringify({event:'remote_publication_worker_finished',host,startedAt,finishedAt:Date.now(),assigned:tasks.length,confirmed:results.filter(result=>result.confirmed).length}));
  if(results.length!==tasks.length||results.some(result=>!result.confirmed))process.exitCode=1;
}catch(error){
  console.log(JSON.stringify({event:'remote_publication_worker_failed',host,code:/^[a-z_]+$/.test(error.message)?error.message:'remote_publication_worker_error'}));
  process.exitCode=1;
}finally{transport.close();}
