import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {digest} from './app/cloud-state/storage.mjs';
import {executeRemoteRecognition,runRemoteRecognitionPair} from './app/hourly/remote-recognition-worker.mjs';

const dir='image-shards-inputs',ready=JSON.parse(await fs.readFile(dir+'/ready.json')),blobs=new Map();
const {mode,units,release,now}=ready;
const io={executionRelease:release,executionPolicy:units[0].task.executionPolicy,clock:()=>now,
  python:'.recognition-venv/bin/python',readBlob:async hash=>blobs.get(hash)??fs.readFile(dir+'/'+hash+'.image'),
  putBlob:async bytes=>{const hash=digest(bytes);blobs.set(hash,bytes);return {hash,bytes:bytes.length};}
};
io.python=new URL(io.python,import.meta.url).pathname;
const startedAt=Date.now();
const results=[];
if(mode==='serial'){
  for(const a of units)results.push(await executeRemoteRecognition(a,io));
}else{
  const outcomes=await runRemoteRecognitionPair(units,io);
  for(const o of outcomes){if(o.status==='rejected')throw o.reason;results.push(o.value);}
}
const rank=r=>r&&{name:r.name,box:r.box};
const statistic=s=>s&&{value:s.value,sourceBox:s.sourceBox,method:s.method};
const proofs=results.map((result,n)=>{
  assert.equal(result.status,'completed');
  const {report,imageIndices}=JSON.parse(blobs.get(result.result.hash));
  const a=units[n],indices=imageIndices??a.task.images.map((_,i)=>i+1);
  assert(report.complete&&report.images.length===indices.length);
  return {id:a.id,images:report.images.map((image,i)=>{
    const index=indices[i];
    assert.equal(image.sourceSha256,a.task.images[index-1].sha256);
    const ranks=image.ranks,fields=ranks?.profileStatistics?.fields;
    const skin=image.skins.matches.map(({libraryId,name,box,route,inliers})=>({libraryId,name,box,route,inliers}));
    const quantities=image.quantities?.matches.map(({key,value,quantity,box})=>({key,value,quantity,box}));
    return {index,hash:image.sourceSha256,skins:skin.length,
      evidence:digest(JSON.parse(JSON.stringify({skin,quantities,current:rank(ranks?.current),historical:rank(ranks?.historicalHighest),
        matches:statistic(fields?.totalMatches),winRate:statistic(fields?.winRate)})))};
  })};
});
await fs.mkdir('benchmark-result',{recursive:true});
await fs.writeFile('benchmark-result/proof.json',JSON.stringify({mode,release,startedAt,finishedAt:Date.now(),proofs}));
console.log(JSON.stringify({mode,images:proofs.reduce((count,p)=>count+p.images.length,0),seconds:(Date.now()-startedAt)/1000}));
