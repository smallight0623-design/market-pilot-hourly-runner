import fs from 'node:fs/promises';
import path from 'node:path';
import assert from 'node:assert/strict';
import {R2Transport} from './app/cloud-state/r2-transport.mjs';
import {ObjectSnapshotStore} from './app/cloud-state/object-store.mjs';
import {digest} from './app/cloud-state/storage.mjs';
import {readVersion} from './app/configuration/versions.mjs';
import {applyRunConfig} from './app/configuration/runner-config.mjs';
import {installCatalogBank} from './app/catalog/runtime.mjs';
import {loadWorkerConfig} from './app/cloud-state/worker-config.mjs';
import {remotePublicationClaimsCurrent} from './app/hourly/remote-publication-pool.mjs';
import {readRemotePublicationPlan,executeRemotePublicationTask} from './app/hourly/remote-publication-worker.mjs';
import {executeRemoteListTask,remoteListLeaseCurrent} from './app/hourly/remote-list-pool.mjs';
import {executeRemoteDetailTask} from './app/hourly/remote-detail-pool.mjs';
import {readScraplingDetail} from './app/scrapling/provider.mjs';
import {readPublicPage} from './app/cloud-trial/stage1.mjs';
import {browserLaunchOptions} from './app/hourly/browser-runtime.mjs';
import {shadowDiscord} from './pipeline-shadow-discord.mjs';

const e=process.env,host=Number(e.REMOTE_HOST),parent=e.REMOTE_SHADOW_PARENT,planHash=e.REMOTE_PLAN_HASH,stage=e.REMOTE_STAGE;
const candidate=JSON.parse(await fs.readFile('pipeline-plan.json','utf8'));
assert.equal(e.GITHUB_REF,'refs/heads/test/dec24-pipeline');assert.equal(e.GITHUB_RUN_ATTEMPT,'1');
assert(/^\d+$/.test(parent)&&Number.isInteger(host)&&host>=0&&host<10&&/^[a-f0-9]{64}$/.test(planHash));
assert.equal(e.APPROVED_PACKAGE_SHA,candidate.after);assert.equal(digest(await fs.readFile('hourly-package.zip')),candidate.after);
assert(['list','detail','publication'].includes(stage));
const transport=new R2Transport({endpoint:e.R2_ENDPOINT,bucket:'market-pilot-state-trial',prefix:'i015-trial/pipeline-shadow-'+parent,accessKeyId:e.R2_ACCESS_KEY_ID,secretAccessKey:e.R2_SECRET_ACCESS_KEY},{maxRequests:400,maxUploadBytes:70*1024*1024});
const store=new ObjectSnapshotStore(transport,{reuseBlobs:true}),configTransport={get:(key,max)=>transport.getConfig(key,max)};
const configCurrent=async plan=>plan.release===candidate.after&&(await readVersion(configTransport,{expectedReleaseHash:plan.release})).head.hash===plan.configHash;
let browser;
try{
  if(stage==='publication'){
    const plan=await readRemotePublicationPlan(store,planHash);
    assert.equal(plan.runId,parent);assert(host<plan.hosts);
    const configVersion=await readVersion(configTransport),runConfig=await applyRunConfig({transport:configTransport,root:path.resolve('app'),releaseHash:plan.release});
    assert.equal(runConfig.configHash,plan.configHash);
    await installCatalogBank(configVersion.version.documents.library,{get:(key,max)=>transport.getCatalog(key,max)});
    const config=loadWorkerConfig('gpt-4.1'),mock=shadowDiscord();
    const current=async(p,task)=>await configCurrent(p)&&await remotePublicationClaimsCurrent(transport,p,planHash,task);
    const tasks=plan.tasks.filter((_,index)=>index%plan.hosts===host);
    for(const task of tasks){
      const result=await executeRemotePublicationTask({store,planHash,plan,task,env:mock.env,config,current,fetcher:mock.fetcher});
      assert(result.confirmed,'shadow_publication_task_unconfirmed');
    }
    console.log(JSON.stringify({event:'shadow_publication_finished',host,assigned:tasks.length,mockPosts:mock.posts,realDiscordCalls:0}));
  }else{
    const current=async plan=>plan.runId==='collect-'+parent&&await configCurrent(plan)&&await remoteListLeaseCurrent(transport,plan);
    if(stage==='list'){
      const receipt=await executeRemoteListTask({store,planHash,host,current,async read(url,save){
        const {chromium}=await import('./app/cloud-trial/node_modules/playwright/index.mjs');
        browser=await chromium.launch({...browserLaunchOptions({MARKET_BROWSER_CHANNEL:'chrome'}),env:{PATH:e.PATH,HOME:e.HOME,LANG:e.LANG??'C.UTF-8'}});
        const context=await browser.newContext({locale:'zh-TW',timezoneId:'Asia/Taipei',viewport:{width:1280,height:900}}),page=await context.newPage();
        return readPublicPage(page,url,'list',save,()=>new Date().toISOString(),{maxListScrolls:24,retryTransientList:true,browserVersion:browser.version(),retryPageFactory:()=>context.newPage()});
      }});
      console.log(JSON.stringify({event:'shadow_list_finished',host,startedAt:receipt.startedAt,finishedAt:receipt.finishedAt}));
    }else{
      const receipt=await executeRemoteDetailTask({store,planHash,host,current,read:url=>readScraplingDetail(url,{python:e.SCRAPLING_PYTHON})});
      console.log(JSON.stringify({event:'shadow_detail_finished',host,startedAt:receipt.startedAt,finishedAt:receipt.finishedAt}));
    }
  }
}catch(error){
  console.log(JSON.stringify({event:'pipeline_shadow_worker_failed',stage,host,code:/^[a-z_]+$/.test(error.message)?error.message:'shadow_worker_error'}));process.exitCode=1;
}finally{await browser?.close();transport.close();}
