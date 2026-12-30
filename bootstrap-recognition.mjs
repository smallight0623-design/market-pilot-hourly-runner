import {prepareCpuReviewAssets} from './bootstrap-cpu-review.mjs';
import fs from 'node:fs/promises';import path from 'node:path';import {pathToFileURL} from 'node:url';import {spawn} from 'node:child_process';import {downloadBundle} from './bootstrap.mjs';
export function recognitionAssetConfig(m){
 if(m?.version!==1||m.policy!=='fixed-reference-sift-first-aliked16-v1'||!/^[a-f0-9]{64}$/.test(m.assetBundleSha256??'')||!Number.isSafeInteger(m.assetBundleBytes)||m.assetBundleBytes<1||m.assetBundleBytes>96*1024*1024||!Number.isSafeInteger(m.totalBytes)||m.totalBytes<1||m.totalBytes>110*1024*1024||!m.files||Object.keys(m.files).length>1200)throw Error('recognition_asset_configuration');
 return {sha:m.assetBundleSha256,bytes:m.assetBundleBytes};
}
export async function prepareRecognitionAssets(env,{app='app',python=env.PYTHON??'python3'}={}){
 const manifest=path.resolve(app,'recognition/learned-assets.json');let text;
 try{text=await fs.readFile(manifest,'utf8');}catch(error){if(error.code==='ENOENT'&&env.RECOGNITION_ASSETS_REQUIRED!=='1')return {event:'recognition_assets_status',status:'not_configured'};throw error;}
 if(Buffer.byteLength(text)>512*1024)throw Error('recognition_asset_manifest_size');
 const config=recognitionAssetConfig(JSON.parse(text)),output=path.resolve('recognition-assets.zip');
 await downloadBundle({...env,APPROVED_PACKAGE_SHA:config.sha},{output});
 if((await fs.stat(output)).size!==config.bytes)throw Error('recognition_asset_size');
 const receipt=await new Promise((resolve,reject)=>{
  const p=spawn(python,[path.resolve(app,'recognition/extract_assets.py'),output,manifest,path.resolve(app,'recognition/learned-assets'),path.resolve(app)],{windowsHide:true,stdio:['ignore','pipe','ignore']});let stdout='';const timer=setTimeout(()=>{p.kill();reject(Error('recognition_asset_extract_timeout'));},60000);
  p.stdout.on('data',b=>{stdout+=b;if(stdout.length>4096)p.kill();});p.once('error',()=>{clearTimeout(timer);reject(Error('recognition_asset_extract_unavailable'));});p.once('close',code=>{clearTimeout(timer);if(code!==0)return reject(Error('recognition_asset_extract_failed'));try{resolve(JSON.parse(stdout));}catch{reject(Error('recognition_asset_receipt'));}});
 });
 if(receipt.status!=='ready'||receipt.assetBundleSha256!==config.sha||receipt.combinedApplicationBytes>192*1024*1024)throw Error('recognition_asset_receipt');
 const cpuReviewAssets=await prepareCpuReviewAssets(env,{app,python});
 return {event:'recognition_assets_status',...receipt,...(cpuReviewAssets?{cpuReviewReady:true}:{})};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(path.resolve(process.argv[1])).href){
 prepareRecognitionAssets(process.env).then(r=>console.log(JSON.stringify(r))).catch(()=>{console.log(JSON.stringify({event:'recognition_assets_status',status:'unavailable',baseRecognitionPreserved:true}));if(process.env.RECOGNITION_ASSETS_REQUIRED==='1')process.exitCode=1;});
}

