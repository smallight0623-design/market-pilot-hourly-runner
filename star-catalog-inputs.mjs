import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {digest} from './app/cloud-state/storage.mjs';
import {R2Transport} from './app/cloud-state/r2-transport.mjs';
import {ObjectSnapshotStore} from './app/cloud-state/object-store.mjs';
import {readVersion} from './app/configuration/versions.mjs';
import {installCatalogBank} from './app/catalog/runtime.mjs';
import {mergePossibleResources} from './app/resource-library/possible-resources.mjs';
const env=process.env,plan=JSON.parse(await fs.readFile('star-catalog-plan.json'));
const t=new R2Transport({endpoint:env.R2_ENDPOINT,bucket:'market-pilot-state-trial',prefix:'i015-trial/hourly-live-v1',accessKeyId:env.R2_ACCESS_KEY_ID,secretAccessKey:env.R2_SECRET_ACCESS_KEY},{maxRequests:650});
try {
 const store=new ObjectSnapshotStore(t),config=await readVersion({get:(k,m)=>t.getConfig(k,m)}),library=config.version.documents.library;
 await installCatalogBank(library,{get:(k,m)=>t.getCatalog(k,m)});
 const {data}=await store.read(),records=data.metadata.hourly.records;
 const featured={'2421290257':'筱清 蜜莉姆·拿渥','2421292950':'亥犽 怪盜基德','2421287336':'亥犽 次元突破'};
 await fs.mkdir('listing-originals',{recursive:true});
 for(const s of plan.samples){
  const row=records[s.id];
  assert.equal(row.contentHash,s.contentHash);
  assert.equal(row.messageId,s.messageId);
  const before=row.analysis,after=mergePossibleResources(before,row,library,{separateSellerResources:true});
  if(featured[s.id])assert(after.cardView.featuredResources.includes(featured[s.id]),s.id+' featured');
  else assert(!after.cardView.featuredResources.includes('勇 江戶川柯南'),'accessory mistaken for skin');
  assert.deepEqual(before.pricingAssets,after.pricingAssets);
  const old=JSON.parse(await store.getBlob(s.checkpoint));
  assert.equal(old.hydrated.images[0].sha256,s.imageSha);
  await fs.writeFile('listing-originals/'+s.id+'.json',JSON.stringify(old.adopted.images[0].skins.matches));
 }
 for(const s of [...plan.samples,...plan.controls,...plan.additional,...plan.sectionCases,...plan.denseCases]){
  const bytes=await store.getBlob(s.imageSha);
  assert.equal(digest(bytes),s.imageSha);
  await fs.writeFile('listing-originals/'+s.id+'.webp',bytes);
 }
 const checkpoint=JSON.parse(await store.getBlob(plan.sectionCheckpoint));
 assert.equal(checkpoint.hydrated.images[0].sha256,plan.sectionCases[0].imageSha);
 await fs.writeFile('listing-originals/2421300599.json',JSON.stringify(checkpoint.adopted.images[0].skins.matches));
 const old='d46f8900e28b4817e17035f6a942341a8a0a5ad41eea519048a592177e3e8e5f';
 const oldMeta='55e725912138bd7f9fcf1ea7818dcf9028f2a733ca93b16331d769ed75fad49b';
 for(const [h,ext,limit] of [[old,'npz',40*1024*1024],[oldMeta,'json',1024*1024]]){
  const archived=await t.getCatalog('console-catalog-v1/features/'+h+'.'+ext,limit);
  assert.equal(digest(archived.bytes),h);
  await fs.writeFile('listing-originals/archived-bank.'+ext,archived.bytes);
 }
 console.log('Verified the original seller claims and downloaded six source-bound images.');
}finally{t.close();}
