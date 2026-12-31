import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {gzipSync, gunzipSync} from 'node:zlib';
import {R2Transport} from './app/cloud-state/r2-transport.mjs';
import {ObjectSnapshotStore} from './app/cloud-state/object-store.mjs';
import {digest} from './app/cloud-state/storage.mjs';

const env=process.env;
const mode=env.ARCHIVE_MODE;
assert(['preview','apply'].includes(mode));
assert.equal(env.GITHUB_REF,'refs/heads/main');
assert.equal(digest(await fs.readFile('hourly-package.zip')),env.APPROVED_PACKAGE_SHA);
const transport=new R2Transport({
  endpoint:env.R2_ENDPOINT,bucket:'market-pilot-state-trial',prefix:'i015-trial/hourly-live-v1',
  accessKeyId:env.R2_ACCESS_KEY_ID,secretAccessKey:env.R2_SECRET_ACCESS_KEY
},{maxRequests:2200,maxUploadBytes:100*1024*1024});
const store=new ObjectSnapshotStore(transport,{compressSnapshots:true,cacheSnapshots:true,reuseOwnedSegments:true,serializeCommits:true,maxBlobCacheBytes:32*1024*1024});
const fields=['budget','priorReview','listCoverage'];
const day=86400000;
const guard=192*1024*1024;
const now=Date.now();
const cutoff=now-7*day;
const operations=data=>data.metadata.hourly;
const inactive=data=>{
  const op=operations(data);
  assert.equal(op.publisherReleaseHash,env.APPROVED_PACKAGE_SHA);
  assert(op.enabled && !op.lease && !op.collectionLease && !data.metadata.gifts?.lease,'active_run');
};
const preserve=data=>{
  const op=operations(data);
  const {runs,...unchanged}=op;
  return digest({...data,metadata:{...data.metadata,hourly:unchanged}});
};
try{
  const before=await store.read();
  inactive(before.data);
  assert.equal(store.capacity.status,'critical');
  const source=operations(before.data).runs;
  const details={};
  for(const [slot,row] of Object.entries(source)){
    if(!/^\d{4}-\d\d-\d\dT\d\d:(00|30):00\.000Z$/.test(slot)||Date.parse(slot)>=cutoff)continue;
    if(!Number.isFinite(Date.parse(row.finishedAt))||Date.parse(row.finishedAt)>=cutoff||row.archivedDiagnostics)continue;
    const selected=Object.fromEntries(fields.filter(key=>key in row).map(key=>[key,row[key]]));
    if(Object.keys(selected).length)details[slot]={runId:row.runId,fields:selected};
  }
  const entries=Object.entries(details).sort(([a],[b])=>a.localeCompare(b));
  assert(entries.length>0,'no_finished_history');
  const raw=Buffer.from(JSON.stringify({version:1,table:'hourly.runs',entries}));
  const packed=gzipSync(raw);
  assert(packed.length<=5*1024*1024);
  const hash=digest(packed);
  const rawBytes=entries.reduce((bytes,[,item])=>bytes+Buffer.byteLength(JSON.stringify(item.fields)),0);
  const revision=before.revision;
  assert(store.capacity.logicalBytes-rawBytes+entries.length*160<guard-4*1024*1024,'insufficient_capacity_recovered');
  const report={revision,release:env.APPROVED_PACKAGE_SHA,archiveHash:hash,entries:entries.length,rawBytes,packedBytes:packed.length,beforeBytes:store.capacity.logicalBytes};
  console.log(JSON.stringify({status:'archive_plan',...report}));
  if(mode==='apply'){
    assert.equal(String(revision),env.EXPECTED_REVISION);
    assert.equal(hash,env.EXPECTED_ARCHIVE_HASH);
    const unchanged=preserve(before.data);
    const receipt=await store.putBlob(packed);
    assert.equal(receipt.hash,hash);
    const readback=await store.getBlob(hash,{fresh:true});
    assert(gunzipSync(readback).equals(raw),'archive_readback_mismatch');
    await store.transact(data=>{
      inactive(data);
      const target=operations(data).runs;
      for(const [slot,item] of entries){
        const row=target[slot];
        assert.equal(row.runId,item.runId);
        for(const [key,value] of Object.entries(item.fields)){
          assert.deepEqual(row[key],value);
          delete row[key];
        }
        row.archivedDiagnostics={hash,version:1};
      }
    },{expectedRevision:revision});
    const after=await store.read();
    assert.equal(after.revision,revision+1);
    assert.equal(preserve(after.data),unchanged);
    for(const [slot,item] of entries){
      const row=operations(after.data).runs[slot];
      assert.equal(row.runId,item.runId);
      assert.equal(row.archivedDiagnostics?.hash,hash);
      assert(Object.keys(item.fields).every(key=>!(key in row)));
    }
    assert(store.capacity.logicalBytes<guard,'capacity_not_recovered');
    console.log(JSON.stringify({status:'archive_verified',...report,afterRevision:after.revision,afterBytes:store.capacity.logicalBytes,businessDataPreserved:true}));
  }
}finally{transport.close();}
