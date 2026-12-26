import assert from 'node:assert/strict';
import fs from 'node:fs/promises';

const root='shard-proofs';
const load=async mode=>JSON.parse(await fs.readFile(root+'/shards-'+mode+'/proof.json'));
const baseline=await load('serial');
const hosts=await Promise.all([0,1,2,3,4].map(load));
const merged=new Map(),hostCount=new Map();
for(const host of hosts){
  assert.equal(host.release,baseline.release);
  for(const row of host.proofs){
    if(!merged.has(row.id)){merged.set(row.id,new Map());hostCount.set(row.id,0);}
    hostCount.set(row.id,hostCount.get(row.id)+1);
    const images=merged.get(row.id);
    for(const image of row.images){
      assert(!images.has(image.index),'original_dispatched_more_than_once');
      images.set(image.index,image);
    }
  }
}
assert.deepEqual([...merged.keys()].sort(),baseline.proofs.map(r=>r.id).sort());
const listings=baseline.proofs.map(row=>{
  const images=[...merged.get(row.id).values()].sort((a,b)=>a.index-b.index);
  for(const [i,image] of images.entries())assert.deepEqual(image,row.images[i],row.id+'_image_'+image.index+'_quality');
  assert.equal(images.length,row.images.length);
  return {id:row.id,count:images.length,hosts:hostCount.get(row.id)};
});
assert.deepEqual(listings,[{id:'2421281296',count:20,hosts:4},{id:'2421282076',count:2,hosts:1},{id:'2421282095',count:2,hosts:1}]);
const proof={release:baseline.release,listings,baselineSeconds:(baseline.finishedAt-baseline.startedAt)/1000,
  distributedWallSeconds:(Math.max(...hosts.map(x=>x.finishedAt))-Math.min(...hosts.map(x=>x.startedAt)))/1000,quality:'identical'};
await fs.writeFile('image-shards-verified.json',JSON.stringify(proof));
console.log(JSON.stringify(proof));
