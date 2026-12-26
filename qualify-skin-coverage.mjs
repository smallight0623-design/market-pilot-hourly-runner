import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {R2Transport} from './app/cloud-state/r2-transport.mjs';
import {ObjectSnapshotStore} from './app/cloud-state/object-store.mjs';
import {readVersion} from './app/configuration/versions.mjs';
import {installCatalogBank} from './app/catalog/runtime.mjs';
import {runAdoptedRecognition, resumableRecognition} from './app/recognition/runtime.mjs';
import {validateRemoteWorkerReport} from './app/hourly/remote-recognition-worker.mjs';
import {fixedAssetContext} from './app/recognition/fixed-proof.mjs';
import {adoptedPatternReport} from './app/recognition/authority.mjs';
import {applyPatternSkinAuthority} from './app/cloud-state/pattern-authority.mjs';
import {mergePossibleResources} from './app/resource-library/possible-resources.mjs';

const e = process.env;
const skinIds = {veldora: 'user-skin-a8f30a7f-2953-469c-8499-c44c65e363ec',
  echo: 'user-skin-19d01264-ba7e-483b-b273-967a39e03bf1', benimaru: 'user-skin-56160b5a-a537-4338-ba84-2afa18fe5364'};
const cases = {
  2421274808: {hash:'d92c061f65b2dd4bc65c34200c928448dd324fb318accb383644cd7ff415a5f7',
    add:[skinIds.veldora,skinIds.echo,skinIds.benimaru], route:'showcase_card'},
  2421274208: {hash:'9fe3ec3125bb9e99903951cc03b2f59172d713fb386172781a2e2d7c333c0671',
    add:[skinIds.veldora], route:'dense_recheck'},
  2421279128: {hash:'027a475ef59c5ebf479af484200304bd0a309b978042bfe5a5baf4f723a9c618',add:[]},
  2421279298: {hash:'f8dcf4954a23d972a7f4ee4c031933ea53e8d4d22342d6e3aa57abebdba67a95',add:[]},
  2421279299: {hash:'f8564c8f5f4dc2905e39cd9cfe64e670bf33962e0395e54b3ca58ffc9dc3bf2f',add:[]}
};
const spec=cases[e.QUALIFY_PRODUCT];
assert(spec);
const r2=new R2Transport({endpoint:e.R2_ENDPOINT,bucket:'market-pilot-state-trial',prefix:'i015-trial/hourly-live-v1',
  accessKeyId:e.R2_ACCESS_KEY_ID,secretAccessKey:e.R2_SECRET_ACCESS_KEY},{maxRequests:50,maxUploadBytes:1});
const store=new ObjectSnapshotStore(r2);
const proof={id:e.QUALIFY_PRODUCT,release:e.APPROVED_PACKAGE_SHA,slices:[],productionWrites:0,sourceCalls:0,discordCalls:0};
try {
 const config=await readVersion({get:(key,max)=>r2.getConfig(key,max)});
 const library=config.version.documents.library;
 const installed=await installCatalogBank(library,{get:(key,max)=>r2.getCatalog(key,max)});
 const bank={...library.catalog.featureBank,referenceCount:installed.referenceCount};
 const baseline=JSON.parse(await store.getBlob(spec.hash,{fresh:true}));
 const images=baseline.hydrated.images;
 const originals=await Promise.all(images.map(async image=>({bytes:await store.getBlob(image.sha256,{fresh:true})})));
 const task={images,bank,fixedAssets:fixedAssetContext()};
 assert.equal(baseline.adopted.skinBankIdentity.metadataHash,bank.metadataHash);
 let report=null;
 for(let number=1;number<=3;number++){
  const started=Date.now();
  report=await runAdoptedRecognition(originals,{productId:proof.id,python:e.RECOGNITION_PYTHON,maxSeconds:360,
    skinBank:bank,readProfileStatistics:true,resumeReport:resumableRecognition(report)?report:null});
  validateRemoteWorkerReport(report,task,originals);
  const slice={number,ms:Date.now()-started,complete:report.complete,images:report.images.map(i=>({status:i.status,coverage:i.skins?.fixedReview?.coverageComplete}))};
  proof.slices.push(slice);
  console.log(JSON.stringify(slice));
  if(report.complete)break;
  assert(resumableRecognition(report),'no_recognition_progress');
 }
 assert(report.complete,'recognition_incomplete');
 for(const [index,image] of report.images.entries()){
  const before=baseline.adopted.images[index];
  const actual=(image.skins?.matches??[]).map(m=>m.libraryId);
  const expected=[...new Set([...(before.skins?.matches??[]).map(m=>m.libraryId),...(index===0?spec.add:[])])].sort();
  assert.deepEqual([...actual].sort(),expected,'changed_or_unexpected_skin_identity');
 }
 const newMatches=report.images[0].skins.matches.filter(m=>spec.add.includes(m.libraryId));
 assert(newMatches.every(m=>m.route===spec.route),'wrong_recovery_route');
 const pattern=adoptedPatternReport(report,library);
 const row={game:library.game,title:'',detail:{description:''},hourlyImages:images,contentHash:spec.hash};
 const authority=applyPatternSkinAuthority({cardView:{}},row,library,{report:pattern});
 const rendered=mergePossibleResources(authority,row,library,{separateSellerResources:true});
 const displayed=rendered.possibleResourceReview.resources;
 for(const id of spec.add) assert(displayed.some(row=>row.libraryId===id&&row.evidence.some(e=>
  e.source==='image'&&e.ownership==='image_holding_unverified')),'verified_skin_missing_from_card_resources');
 Object.assign(proof,{complete:true,added:newMatches.map(m=>({id:m.libraryId,route:m.route,inliers:m.inliers})),
  controlsExact:spec.add.length===0,unexpected:0});
 console.log(JSON.stringify(proof));
} finally {
 r2.close();
 await fs.mkdir('proof',{recursive:true});
 await fs.writeFile('proof/'+e.QUALIFY_PRODUCT+'.json',JSON.stringify(proof));
}
