import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {R2Transport} from './app/cloud-state/r2-transport.mjs';
import {ObjectSnapshotStore} from './app/cloud-state/object-store.mjs';
import {digest} from './app/cloud-state/storage.mjs';
import {executeRemoteListTask,remoteListLeaseCurrent} from './app/hourly/remote-list-pool.mjs';
import {browserLaunchOptions} from './app/hourly/browser-runtime.mjs';
import {readPublicPage} from './app/cloud-trial/stage1.mjs';
import {readVersion} from './app/configuration/versions.mjs';
import {controlGate} from './app/monitor-control.mjs';
import {chromium} from './app/cloud-trial/node_modules/playwright/index.mjs';

const env=process.env,host=Number(env.REMOTE_HOST),planHash=env.REMOTE_PLAN_HASH;
assert.equal(env.GITHUB_REPOSITORY,'smallight0623-design/market-pilot-hourly-runner');
assert.equal(env.GITHUB_REF,'refs/heads/main');
assert.equal(env.GITHUB_RUN_ATTEMPT,'1');
assert(Number.isInteger(host)&&host>=0&&host<6&&/^[a-f0-9]{64}$/.test(planHash));
assert.equal(digest(await readFile('hourly-package.zip')),env.APPROVED_PACKAGE_SHA);
const transport=new R2Transport({endpoint:env.R2_ENDPOINT,bucket:'market-pilot-state-trial',prefix:'i015-trial/hourly-live-v1',accessKeyId:env.R2_ACCESS_KEY_ID,secretAccessKey:env.R2_SECRET_ACCESS_KEY},{maxRequests:80,maxUploadBytes:32*1024*1024});
const store=new ObjectSnapshotStore(transport,{reuseBlobs:true});
const monitor=controlGate({get:(key,max)=>transport.getControl(key,max)},'aov-8591');
const current=async plan=>plan.release===env.APPROVED_PACKAGE_SHA&&await monitor()&&
  await remoteListLeaseCurrent(transport,plan)&&
  (await readVersion({get:(key,max)=>transport.getConfig(key,max)},{expectedReleaseHash:plan.release}))?.head.hash===plan.configHash;
let browser;
try{
  const receipt=await executeRemoteListTask({store,planHash,host,current,async read(url,save){
    const browserEnv=Object.fromEntries(['PATH','HOME','LANG','TMPDIR','DISPLAY'].filter(key=>env[key]).map(key=>[key,env[key]]));
    browser=await chromium.launch({...browserLaunchOptions(env),env:browserEnv});
    const context=await browser.newContext({locale:'zh-TW',timezoneId:'Asia/Taipei',viewport:{width:1280,height:900}});
    const page=await context.newPage();
    return readPublicPage(page,url,'list',save,()=>new Date().toISOString(),{
      maxListScrolls:24,retryTransientList:true,browserVersion:browser.version(),retryPageFactory:()=>context.newPage()
    });
  }});
  console.log(JSON.stringify({event:'remote_list_head_finished',host,startedAt:receipt.startedAt,finishedAt:receipt.finishedAt}));
}catch(error){
  console.log(JSON.stringify({event:'remote_list_head_failed',host,code:/^[a-z_]+$/.test(error.message)?error.message:'remote_list_worker_error'}));
  process.exitCode=1;
}finally{
  await browser?.close();
  transport.close();
}
