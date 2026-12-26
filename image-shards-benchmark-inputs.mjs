import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {digest} from './app/cloud-state/storage.mjs';
import {R2Transport} from './app/cloud-state/r2-transport.mjs';
import {readVersion} from './app/configuration/versions.mjs';
import {installCatalogBank} from './app/catalog/runtime.mjs';
import {assignRemoteRecognition} from './app/hourly/remote-recognition-contract.mjs';
import {recognitionWorkForHost} from './app/hourly/remote-recognition-pool.mjs';
import {downloadBundle} from './bootstrap.mjs';

const historicalPlans=[
  '80c056e3296d240e1cda35997fd9778e57b47b8eafcc7cbd1186d25f84965fdd',
  'd0e2df68474353e99e58a4a06370a479c5369905742a7687d868fdb718052374'
];
const targetIds=['2421281296','2421282076','2421282095'];
const now=Date.parse('2026-12-26T10:55:00Z');
const mode=process.argv[2],release=JSON.parse(await fs.readFile('image-shards-plan.json')).after;
const env=process.env,dir='image-shards-inputs';
assert(mode==='serial'||/^[0-4]$/.test(mode));
await fs.mkdir(dir,{recursive:true});
const download=(hash,output)=>downloadBundle({...env,APPROVED_PACKAGE_SHA:hash},{output:dir+'/'+output});
const plans=await Promise.all(historicalPlans.map(async (hash,n)=>{
  await download(hash,'source-plan-'+n+'.json');
  return JSON.parse(await fs.readFile(dir+'/source-plan-'+n+'.json'));
}));
const assignments=targetIds.map((id,n)=>{
  const {taskId,...source}=plans.flatMap(plan=>plan.assignments).find(a=>a.id===id).task;
  assert.equal(digest(source),taskId);
  assert.equal(source.images.length,n===0?20:2);
  const body={...source,executionRelease:release,sourceRelease:release};
  const task={...body,taskId:digest(body)};
  const claim=assignRemoteRecognition(task,{batchId:'originals',owner:'isolated',generation:n+1,expiresAt:new Date(now+25*60000).toISOString(),now});
  return {id,task,claim};
});
assert.deepEqual(plans[0].bank,plans[1].bank);
const transport=new R2Transport({endpoint:env.R2_ENDPOINT,bucket:'market-pilot-state-trial',prefix:'i015-trial/hourly-live-v1',accessKeyId:env.R2_ACCESS_KEY_ID,secretAccessKey:env.R2_SECRET_ACCESS_KEY},{maxRequests:30});
try {
  const active=await readVersion({get:(key,max)=>transport.getConfig(key,max)});
  const library=active.version.documents.library,{referenceCount,...bank}=plans[0].bank;
  assert.deepEqual(library.catalog.featureBank,bank);
  assert.equal((await installCatalogBank(library,{get:(key,max)=>transport.getCatalog(key,max)})).referenceCount,referenceCount);
} finally {
  transport.close();
}
const {planRecognitionWork:split}=await import('./app/hourly/remote-recognition-images.mjs');
const work=split(assignments,new Map(),10);
assert.equal(work.length,5);
const units=mode==='serial'?assignments:recognitionWorkForHost({assignments,work},Number(mode));
const hashes=new Set(units.flatMap(a=>(a.imageIndices??a.task.images.map((_,n)=>n+1)).map(n=>a.task.images[n-1].sha256)));
await Promise.all([...hashes].map(hash=>download(hash,hash+'.image')));
await fs.writeFile(dir+'/ready.json',JSON.stringify({mode,units,release,now}));
