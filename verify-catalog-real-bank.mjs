import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {R2Transport} from './app/cloud-state/r2-transport.mjs';
import {readVersion,baseVersion,publishVersion,hash} from './app/configuration/versions.mjs';
import {applyCatalogOperation} from './app/catalog/core.mjs';
import {processCatalogPublication} from './app/catalog/publish.mjs';
import {descriptorBuilder,installCatalogBank} from './app/catalog/runtime.mjs';

// Every publication below writes to this process's Map. The only cloud API
// exposed to the simulation is a bounded GET of the current immutable inputs.
const e=process.env,remote=new R2Transport({endpoint:e.R2_ENDPOINT,bucket:'market-pilot-state-trial',prefix:'i015-trial/hourly-live-v1',accessKeyId:e.R2_ACCESS_KEY_ID,secretAccessKey:e.R2_SECRET_ACCESS_KEY},{maxRequests:30});
const map=new Map();let seq=0,builds=0;
const t={async get(k,max){const o=map.get(k);if(o){assert(o.bytes.length<=max);return {...o,bytes:Buffer.from(o.bytes)};}assert(k.startsWith('console-catalog-v1/features/'),'unexpected_remote_key');return remote.getCatalog(k,max);},async putIf(k,b,c){const old=map.get(k);if(c.absent&&old||c.etag&&c.etag!==old?.etag)throw Object.assign(Error('precondition_failed'),{code:'precondition_failed'});map.set(k,{bytes:Buffer.from(b),etag:'memory-'+(++seq)});}};
let initial;
try{
 const current=await readVersion({get:(k,max)=>remote.getConfig(k,max)});assert(current);
 initial=structuredClone(current.version.documents.library);
 const base=baseVersion(current.version.documents,current.version.releaseHash);await publishVersion(t,base);
 const makeDraft=v=>{const d=v.documents,refs=new Map(d.library.catalog.assets.map(a=>[a.id,a]));const categories=d.tiers.tiers.filter(x=>x.id!=='unclassified').map(x=>({id:x.id,name:x.label??x.name??x.id,unitTwd:x.unitTwd}));categories.push({id:'unclassified',name:'未分類',unitTwd:0});return {version:1,revision:0,baseConfigurationRevision:v.revision,baseDocumentHash:v.documentHash,sourceDocuments:structuredClone(d),categories,assets:d.library.entries.filter(a=>a.type!=='hero').map((a,i)=>{const r=refs.get(a.id),category=d.tiers.skinRules.find(x=>x.name===a.name)?.tier;return {...structuredClone(a),number:r?.number??i+1,categoryId:a.type==='skin'?(categories.some(c=>c.id===category)?category:'unclassified'):null,references:structuredClone(r?.references??[]),referenceStatus:r?.referenceStatus??(a.type==='skin'?'ready':'not_applicable')};})};};
 const actualBuilder=descriptorBuilder({get:(k,max)=>remote.getCatalog(k,max)});
 async function publish(draft){const id='catalog-'+randomUUID(),key='console-catalog-v1/publication.json';const job={version:1,id,status:'queued',baseDocumentHash:draft.baseDocumentHash,releaseHash:base.releaseHash,catalog:draft,reviewHash:hash({base:draft.baseDocumentHash,catalog:draft})};map.set(key,{bytes:Buffer.from(JSON.stringify(job)),etag:'memory-'+(++seq)});const r=await processCatalogPublication({transport:t,configTransport:t,releaseHash:base.releaseHash,buildBank:async(...args)=>{builds++;return actualBuilder(...args);},runId:'isolated-real-bank'});assert.equal(r.status,'applied');return (await readVersion(t)).version;}
 let draft=makeDraft(base);const category=draft.categories.find(x=>x.id!=='unclassified');draft=applyCatalogOperation(draft,{type:'editCategory',id:category.id,name:category.name,unitTwd:category.unitTwd+1});
 const priced=await publish(draft);assert.equal(builds,0);assert.deepEqual(priced.documents.library.catalog.featureBank,initial.catalog.featureBank);
 draft=makeDraft(priced);const target=draft.assets.find(a=>a.type==='skin'&&a.enabled&&a.recognitionScope==='full_frame'&&a.references.length);assert(target,'no_existing_full_frame_resource');draft=applyCatalogOperation(draft,{type:'setFeatured',id:target.id,featured:true});
 const scoped=await publish(draft);assert.equal(builds,1);const bank=scoped.documents.library.catalog.featureBank;
 assert.equal(bank.npzHash,initial.catalog.featureBank.npzHash);assert.equal(bank.fingerprint,initial.catalog.featureBank.fingerprint);assert.notEqual(bank.metadataHash,initial.catalog.featureBank.metadataHash);
 const installed=await installCatalogBank(scoped.documents.library,t);assert.equal(installed.scopeOnlyBasePreserved,true);
 const check=spawnSync('python',['-c',"import sys,json;from asset_contract import compatible_bank;from pathlib import Path;p=Path('app');m=json.loads((p/'recognition/learned-assets.json').read_bytes());i=json.loads(sys.argv[1]);assert compatible_bank(m,i,skin_root=p/'visual-pattern/engine');assert not compatible_bank(m,i)",JSON.stringify({version:1,...bank,referenceCount:installed.referenceCount})],{env:{...process.env,PYTHONPATH:'app/recognition/skin-core'},encoding:'utf8'});assert.equal(check.status,0,check.stderr);
 assert.equal(hash(scoped.documents.model),hash(base.documents.model));
 console.log(JSON.stringify({status:'real_bank_catalog_compatibility_verified',sourceRevision:current.version.revision,references:installed.referenceCount,priceOnlyBuilds:0,scopeOnlyBuilds:1,originalNpzPreserved:true,cryptographicScopeProof:true,productionWrites:0,sourceCalls:0,aiCalls:0,discordCalls:0}));
}finally{try{if(initial)await installCatalogBank(initial,{get:(k,max)=>remote.getCatalog(k,max)});}finally{remote.close();}}
