import fs from 'node:fs/promises';
import path from 'node:path';
import {spawn} from 'node:child_process';
import {downloadBundle} from './bootstrap.mjs';

const validHash = value => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);

export async function prepareCpuReviewAssets(env, {
 app='app', python=env.PYTHON??'python3', download=downloadBundle
}={}) {
 const root=path.resolve(app,'recognition');
 const manifest=path.join(root,'cpu-review-assets.json');
 let body;
 try { body=await fs.readFile(manifest); }
 catch(error) {
  if(error.code==='ENOENT')return null;
  throw error;
 }
 if(body.length>512*1024)throw Error('cpu_review_manifest_size');
 const {version,bundles,lockSha256}=JSON.parse(body);
 if(version!==1||!validHash(lockSha256)||!bundles||Object.keys(bundles).length!==2)throw Error('invalid_cpu_review_manifest');
 const archive={};
 for(const kind of ['model','gallery']){
  const item=bundles[kind];
  if(!validHash(item?.sha256)||!Number.isSafeInteger(item?.bytes)||item.bytes<1||item.bytes>96*1024*1024)
   throw Error('invalid_cpu_review_bundle');
  archive[kind]=path.resolve(`cpu-review-${kind}.zip`);
  await download({...env,APPROVED_PACKAGE_SHA:item.sha256},{output:archive[kind]});
  if((await fs.stat(archive[kind])).size!==item.bytes)throw Error('cpu_review_bundle_size');
 }
 const destination=path.join(root,'cpu-review-assets');
 const result=await new Promise((resolve,reject)=>{
  const child=spawn(python,[path.join(root,'extract_cpu_assets.py'),manifest,archive.model,archive.gallery,destination],
   {windowsHide:true,stdio:['ignore','pipe','ignore']});
  const timeout=setTimeout(()=>child.kill(),60000);
  let output='';
  child.stdout.on('data',chunk=>{output+=chunk;if(output.length>2048)child.kill();});
  child.on('error',error=>{clearTimeout(timeout);reject(error);});
  child.on('close',code=>{
   clearTimeout(timeout);
   if(code!==0)return reject(Error('cpu_review_asset_extract_failed'));
   try{resolve(JSON.parse(output));}catch(error){reject(error);}
  });
 });
 if(result.lockSha256!==lockSha256||!Number.isSafeInteger(result.files))throw Error('cpu_review_asset_receipt');
 return destination;
}
