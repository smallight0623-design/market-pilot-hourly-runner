import fs from 'node:fs/promises';import assert from 'node:assert/strict';import os from 'node:os';
import {runAdoptedRecognition} from './app/recognition/runtime.mjs';
globalThis.fetch=async()=>{throw Error('recognition_timing_network_forbidden');};
const f=JSON.parse(await fs.readFile('recognition-input/fixture.private.json')),images=await Promise.all(f.hydrated.images.map(async(_,i)=>({bytes:await fs.readFile('recognition-input/'+i+'.image')}))),groups=[];
const sorted=xs=>xs.sort((a,b)=>JSON.stringify(a).localeCompare(JSON.stringify(b)));
const semantic=r=>r.images.map(i=>({sourceSha256:i.sourceSha256,status:i.status,width:i.width,height:i.height,skins:sorted((i.skins?.matches??[]).map(m=>({id:m.libraryId,name:m.name}))),quantities:sorted((i.quantities?.matches??[]).map(m=>({key:m.key,value:m.quantity.value,exact:m.quantity.exact}))),currentRank:i.ranks?.current?.name??null,highestRank:i.ranks?.historicalHighest?.name??null}));
async function userRss(){let total=0;for(const name of (await fs.readdir('/proc')).filter(x=>/^\d+$/.test(x))){try{const t=await fs.readFile('/proc/'+name+'/status','utf8');if(Number(t.match(/^Uid:\s+(\d+)/m)?.[1])===process.getuid())total+=Number(t.match(/^VmRSS:\s+(\d+)/m)?.[1]??0)*1024;}catch{}}return total;}
await fs.mkdir('probe-private',{recursive:true});
for(const [count,concurrency]of [[1,1],[20,1],[20,2]]){
 let peak=0;const start=performance.now(),timer=setInterval(()=>userRss().then(n=>peak=Math.max(peak,n)).catch(()=>{}),1000);const tasks=[];
 try{await Promise.all(Array.from({length:concurrency},async(_,task)=>{
  const at=performance.now(),r=await runAdoptedRecognition(images.slice(0,count),{productId:f.entry.row.id,skinBank:f.library.catalog.featureBank,readProfileStatistics:true,maxSeconds:900});const seconds=(performance.now()-at)/1000;
  assert.equal(r.complete,true);assert.equal(r.timedOut,false);assert.equal(r.networkCalls,0);assert.deepEqual(semantic(r),semantic({...f.adopted,images:f.adopted.images.slice(0,count)}),'recognition_assets_counts_or_ranks_changed');
  await fs.writeFile('probe-private/recognition-'+count+'-'+concurrency+'-'+task+'.private.json',JSON.stringify(r));tasks.push({task,seconds,images:count,complete:true,recognizedAssetsCountsAndRanksEqual:true});
 }));}finally{clearInterval(timer);}
 const group={imagesPerItem:count,concurrency,wallSeconds:(performance.now()-start)/1000,meanItemSeconds:tasks.reduce((n,t)=>n+t.seconds,0)/tasks.length,peakUserProcessRssMiB:peak/1024/1024,tasks};groups.push(group);console.log(JSON.stringify({event:'pure_recognition_timing_group',...group}));
 await fs.writeFile('probe-private/soak.private.json',JSON.stringify({status:'verified_completed_groups',metric:'per-item recognition wall time, no queue/download/storage/delivery',sample:'one real twenty-image product reused across controlled concurrency groups; not a population average',cpuCount:os.cpus().length,cpuModel:os.cpus()[0].model,groups,sourceCalls:0,paidRequests:0,aiCalls:0,discordCalls:0,productionWrites:0}));
}
