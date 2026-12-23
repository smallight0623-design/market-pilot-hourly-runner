import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {S3Client,GetObjectCommand,PutObjectCommand} from '@aws-sdk/client-s3';
const e=process.env,mode=e.DRAIN_OPERATION;assert(['pause','resume'].includes(mode));assert.equal(e.GITHUB_REF,'refs/heads/main');assert.equal(e.PAID_8591_ENABLED,'false');
const client=new S3Client({endpoint:e.R2_ENDPOINT,region:'auto',forcePathStyle:true,maxAttempts:1,credentials:{accessKeyId:e.R2_ACCESS_KEY_ID,secretAccessKey:e.R2_SECRET_ACCESS_KEY}});
const prefix='i015-trial/hourly-live-v1/',key='console-monitor-v1/current.json',backup='diagnostics/pool-integration-20261223/'+e.DRAIN_ID+'/drain-before.json',sha=b=>createHash('sha256').update(b).digest('hex');
assert(/^pool-[a-z0-9-]{1,60}$/.test(e.DRAIN_ID));
async function get(k){const r=await client.send(new GetObjectCommand({Bucket:'market-pilot-state-trial',Key:prefix+k}));assert(r.ContentLength<=16384);const bytes=Buffer.from(await r.Body.transformToByteArray());return{bytes,etag:r.ETag,value:JSON.parse(bytes)};}
async function put(k,bytes,condition){await client.send(new PutObjectCommand({Bucket:'market-pilot-state-trial',Key:prefix+k,Body:bytes,ContentType:'application/json',...condition}));assert.equal(sha((await get(k)).bytes),sha(bytes));}
try{
  const current=await get(key),v=current.value;assert(v.version===1&&Number.isSafeInteger(v.revision)&&typeof v.paused==='boolean');
  assert(['aov-8591','facebook-feed'].every(p=>typeof v.projects?.[p]==='boolean'));
  if(mode==='pause'){
    assert.equal(v.paused,false);assert.equal(v.projects['aov-8591'],false);assert.equal(v.projects['facebook-feed'],false);
    const next={...v,projects:{...v.projects,'aov-8591':true,'facebook-feed':true},revision:v.revision+1,updatedAt:new Date().toISOString()},bytes=Buffer.from(JSON.stringify(next));
    await put(backup,Buffer.from(JSON.stringify({before:v,paused:next,pausedHash:sha(bytes)})),{IfNoneMatch:'*'});await put(key,bytes,{IfMatch:current.etag});
  }else{
    const saved=(await get(backup)).value;assert.equal(sha(current.bytes),saved.pausedHash,'control_changed_after_pause');
    const next={...v,projects:{...saved.before.projects},revision:v.revision+1,updatedAt:new Date().toISOString()};await put(key,Buffer.from(JSON.stringify(next)),{IfMatch:current.etag});
  }
  console.log(JSON.stringify({status:'verified',operation:mode,drainId:e.DRAIN_ID,otherControlsPreserved:true}));
}finally{client.destroy();}
