import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {R2Transport} from './app/cloud-state/r2-transport.mjs';
import {ObjectSnapshotStore} from './app/cloud-state/object-store.mjs';
import {digest} from './app/cloud-state/storage.mjs';
import {archivePublishedWork} from './app/hourly/published-archive.mjs';

const env=process.env,mode=env.ARCHIVE_MODE;
assert(['preview','apply'].includes(mode));
assert.equal(env.GITHUB_REF,'refs/heads/main');
assert.equal(digest(await fs.readFile('hourly-package.zip')),env.APPROVED_PACKAGE_SHA);

const transport=new R2Transport({
  endpoint:env.R2_ENDPOINT,bucket:'market-pilot-state-trial',prefix:'i015-trial/hourly-live-v1',
  accessKeyId:env.R2_ACCESS_KEY_ID,secretAccessKey:env.R2_SECRET_ACCESS_KEY
},{maxRequests:2400,maxUploadBytes:120*1024*1024});
const store=new ObjectSnapshotStore(transport,{compressSnapshots:true,cacheSnapshots:true,reuseOwnedSegments:true,serializeCommits:true,maxBlobCacheBytes:32*1024*1024});
const requireIdle=data=>{
  const o=data.metadata.hourly;
  assert.equal(o.publisherReleaseHash,env.APPROVED_PACKAGE_SHA);
  assert(o.enabled&&!o.lease&&!o.collectionLease&&!data.metadata.gifts?.lease,'active_run');
};
const businessHash=data=>{
  const {candidates,...hourly}=data.metadata.hourly;
  return digest({...data,metadata:{...data.metadata,hourly}});
};
try{
  const before=await store.read();
  requireIdle(before.data);
  const initialBytes=store.capacity.logicalBytes;
  assert(initialBytes>175*1024*1024,'archive_not_needed');
  const revision=before.revision;
  const blobs=new Map();
  let previewState;
  const previewStore={
    read:()=>Promise.resolve(before),
    async putBlob(bytes){const hash=digest(bytes);blobs.set(hash,bytes);return {hash,bytes:bytes.length};},
    async getBlob(hash){return blobs.get(hash);},
    async transact(change,{expectedRevision}){
      assert.equal(expectedRevision,revision);
      const o=before.data.metadata.hourly;
      previewState={...before.data,metadata:{...before.data.metadata,hourly:{...o,candidates:structuredClone(o.candidates)}}};
      change(previewState);
    }
  };
  const preview=await archivePublishedWork(previewStore);
  assert(preview.status==='archived'&&preview.archived>0&&previewState);
  const original=before.data.metadata.hourly.candidates,next=previewState.metadata.hourly.candidates;
  const affected=Object.keys(original).filter(id=>original[id].prepared&&!next[id].prepared).sort();
  assert.equal(affected.length,preview.archived);
  const fingerprint=digest(affected.map(id=>[id,next[id].preparedArchive.preparedSha256]));
  const bytes=affected.reduce((n,id)=>n+Buffer.byteLength(JSON.stringify(original[id].prepared)),0);
  assert(bytes>=4*1024*1024,'insufficient_prepared_archive');
  const receipt={revision,release:env.APPROVED_PACKAGE_SHA,archived:affected.length,bytes,capacity:initialBytes,fingerprint};
  console.log(JSON.stringify({status:'prepared_archive_plan',...receipt}));
  if(mode==='apply'){
    assert.equal(String(revision),env.EXPECTED_REVISION);
    assert.equal(fingerprint,env.EXPECTED_ARCHIVE_HASH);
    const originalBusiness=businessHash(before.data);
    const guarded={
      async read(){const state=await store.read();assert.equal(state.revision,revision);requireIdle(state.data);return state;},
      putBlob:bytes=>store.putBlob(bytes),
      getBlob:(hash,options)=>store.getBlob(hash,options),
      transact:(change,options)=>store.transact(state=>{requireIdle(state);return change(state);},options)
    };
    const applied=await archivePublishedWork(guarded);
    assert.equal(applied.archived,preview.archived);
    const after=await store.read();
    assert.equal(after.revision,revision+1);
    assert.equal(businessHash(after.data),originalBusiness);
    const actual=after.data.metadata.hourly.candidates;
    for(const id of affected){
      assert.equal(actual[id].prepared,undefined);
      assert.equal(actual[id].preparedArchive.preparedSha256,next[id].preparedArchive.preparedSha256);
    }
    assert(store.capacity.logicalBytes<initialBytes);
    console.log(JSON.stringify({status:'prepared_archive_verified',...receipt,afterRevision:after.revision,afterBytes:store.capacity.logicalBytes,businessDataPreserved:true}));
  }
}finally{transport.close();}
