import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {execFileSync} from 'node:child_process';
import {digest} from './app/cloud-state/storage.mjs';
import {R2Transport} from './app/cloud-state/r2-transport.mjs';
import {ObjectSnapshotStore} from './app/cloud-state/object-store.mjs';
import {runAdoptedRecognition} from './app/recognition/runtime.mjs';
import {downloadBundle} from './bootstrap.mjs';

const env=process.env,plan=JSON.parse(await fs.readFile('star-catalog-plan.json'));
assert.equal(digest(await fs.readFile('hourly-package.zip')),plan.after);
await downloadBundle({...env,APPROVED_PACKAGE_SHA:plan.candidateBankBundle},{output:'candidate-star-bank.zip'});
execFileSync('python',['-c',`import zipfile,pathlib
with zipfile.ZipFile('candidate-star-bank.zip') as z:
 assert set(z.namelist())=={'feature-bank.json','feature-bank.npz'}
 assert sum(i.file_size for i in z.infolist())<=40*1024*1024
 z.extractall('star-test-bank')
`]);
const meta=await fs.readFile('star-test-bank/feature-bank.json'),npz=await fs.readFile('star-test-bank/feature-bank.npz'),metadata=JSON.parse(meta);
assert.equal(digest(meta),plan.starBank.metadataHash);assert.equal(digest(npz),plan.starBank.npzHash);
assert.equal(metadata.referenceCount,1143);
const engine='app/visual-pattern/engine',old=JSON.parse(await fs.readFile(engine+'/reference-bank.json'));
assert.deepEqual(metadata.entries.slice(0,1140),old.entries);
assert(metadata.entries.slice(1140).every(e=>e.libraryId===plan.starId&&e.name==='星葵 霓光爭霸'));
execFileSync('python',['-c',`import numpy as n
with n.load('app/visual-pattern/engine/reference-bank.npz',allow_pickle=False) as old,n.load('star-test-bank/feature-bank.npz',allow_pickle=False) as new:
 assert len(old.files)==2280 and all(n.array_equal(old[k],new[k]) for k in old.files)
`]);
await fs.writeFile(engine+'/reference-bank.json',meta);
await fs.writeFile(engine+'/reference-bank.npz',npz);
const t=new R2Transport({endpoint:env.R2_ENDPOINT,bucket:'market-pilot-state-trial',prefix:'i015-trial/hourly-live-v1',accessKeyId:env.R2_ACCESS_KEY_ID,secretAccessKey:env.R2_SECRET_ACCESS_KEY},{maxRequests:100});
try{
 const store=new ObjectSnapshotStore(t),images=[];
 for(const h of plan.starImageHashes){
  const bytes=await store.getBlob(h,{fresh:true});
  assert.equal(digest(bytes),h);images.push({bytes});
 }
 const result=await runAdoptedRecognition(images,{productId:'2421310379',skinBank:plan.starBank,maxSeconds:360});
 assert(result.complete&&!result.timedOut);
 const [showcase,proficiency]=result.images;
 assert(showcase.skins.matches.some(m=>m.libraryId===plan.starId&&m.inliers>=20));
 assert.equal(proficiency.skins.screenReview.reason,'hero_proficiency_screen');
 assert.deepEqual(proficiency.skins.matches,[]);
 const denseText=execFileSync('python',['-c',`import sys, pathlib, json
p=pathlib.Path('app/recognition').resolve()
sys.path.insert(0,str(p/'skin-core'))
import matcher
from dense_art_review import DenseArtReview
b=p.parent/'visual-pattern/engine'
matcher.load_bank(b)
identity=json.loads(sys.argv[1]);identity['referenceCount']=1143
assert DenseArtReview(matcher,p,b,identity).asset_status=='active'
print('active')
`,JSON.stringify(plan.starBank)],{encoding:'utf8'}).trim();
 assert.equal(denseText,'active');
 const proof={release:plan.after,images:plan.starImageHashes,bank:plan.starBank,
 descriptorsPreserved:true,showcaseVerified:true,proficiencyRejected:true,denseReviewPreserved:true,report:result};
 await fs.writeFile('proof/star-catalog-target.json',JSON.stringify(proof));
 console.log(JSON.stringify({star:plan.starId,showcase:showcase.skins.matches.filter(m=>m.libraryId===plan.starId).map(m=>m.inliers),proficiency:proficiency.skins.screenReview,denseReview:denseText}));
}finally{t.close();}
