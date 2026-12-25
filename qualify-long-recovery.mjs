import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {R2Transport} from './app/cloud-state/r2-transport.mjs';
import {ObjectSnapshotStore} from './app/cloud-state/object-store.mjs';
import {readVersion} from './app/configuration/versions.mjs';
import {installCatalogBank} from './app/catalog/runtime.mjs';
import {runAdoptedRecognition,resumableRecognition} from './app/recognition/runtime.mjs';
import {validateRemoteWorkerReport} from './app/hourly/remote-recognition-worker.mjs';
import {fixedAssetContext} from './app/recognition/fixed-proof.mjs';

const e=process.env;
const ids=['2421261275','2421262780','2421265297'];
assert(ids.includes(e.QUALIFY_PRODUCT));
const r2=new R2Transport({endpoint:e.R2_ENDPOINT,bucket:'market-pilot-state-trial',prefix:'i015-trial/hourly-live-v1',accessKeyId:e.R2_ACCESS_KEY_ID,secretAccessKey:e.R2_SECRET_ACCESS_KEY},{maxRequests:50,maxUploadBytes:1});
const store=new ObjectSnapshotStore(r2);
const proof={id:e.QUALIFY_PRODUCT,release:e.APPROVED_PACKAGE_SHA,slices:[],productionWrites:0,sourceCalls:0,discordCalls:0};
try{
 const config=await readVersion({get:(key,max)=>r2.getConfig(key,max)});
 const library=config.version.documents.library;
 const installed=await installCatalogBank(library,{get:(key,max)=>r2.getCatalog(key,max)});
 const bank={...library.catalog.featureBank,referenceCount:installed.referenceCount};
 const plan=JSON.parse(await store.getBlob('6910b2d6bbe221d13ab5788e4224209813c60f1b02cf12afd8cf3d84a90a81a6',{fresh:true}));
 const {task}=plan.assignments.find(a=>a.id===e.QUALIFY_PRODUCT);
 assert.deepEqual(task.bank,bank);
 assert.deepEqual(task.fixedAssets,fixedAssetContext());
 const originals=await Promise.all(task.images.map(async image=>({bytes:await store.getBlob(image.sha256,{fresh:true})})));
 let report=null;
 for(let number=1;number<=4;number++){
  const started=Date.now();
  report=await runAdoptedRecognition(originals,{productId:task.productId,python:e.RECOGNITION_PYTHON,maxSeconds:420,skinBank:bank,readProfileStatistics:true,resumeReport:resumableRecognition(report)?report:null});
  validateRemoteWorkerReport(report,task,originals);
  const result={number,ms:Date.now()-started,complete:report.complete,timedOut:report.timedOut,images:report.images.map(i=>({status:i.status,tiles:i.skins?.completedTiles,planned:i.skins?.plannedTiles,matched:i.skins?.matches?.length,review:i.skins?.fixedReview?.status,coverage:i.skins?.fixedReview?.coverageComplete,pending:i.skins?.fixedReview?.pendingCandidates?.length}))};
  console.log(JSON.stringify(result));
  proof.slices.push(result);
  if(report.complete){proof.complete=true;break;}
  assert(resumableRecognition(report),'no_recognition_progress');
 }
 assert(proof.complete,'recognition_incomplete');
} finally{
 r2.close();
 await fs.mkdir('proof',{recursive:true});
 await fs.writeFile('proof/'+e.QUALIFY_PRODUCT+'.json',JSON.stringify(proof));
}
