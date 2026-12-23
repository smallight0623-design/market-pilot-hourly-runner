import {fixedAssetContext} from '../recognition/fixed-proof.mjs';
import test from 'node:test';import assert from 'node:assert/strict';
import {digest} from '../cloud-state/storage.mjs';
import {operational} from './policy.mjs';
import {readRecognitionCheckpoint,saveRecognitionCheckpoint,validateCheckpointImages} from './recognition-checkpoint.mjs';
const now=Date.parse('2026-12-19T05:00:00Z');
function fixture(){
 const image=Buffer.from('original image bytes'),url='https://uploadcdn.8591.com.tw/original.png';
 const entry={row:{id:'123',contentHash:'source',title:'整帳500',askingPrice:500},capture:{observedAt:new Date(now).toISOString(),images:[{url}]},publishedAt:new Date(now-60000).toISOString(),needsAnalysis:true};
 const context={release:'a'.repeat(64),library:'library-v1',config:{pricingHash:'pricing-v1'}},hydrated={images:[{url,sha256:digest(image),evidence:'downloaded_observed_public_image'}],totalBytes:image.length},adopted={version:1,method:'adopted-local-v1',networkCalls:0,images:[{imageIndex:1,sourceSha256:digest(image),status:'completed',width:100,height:100}]};
 const state={metadata:{}};const op=operational(state);op.lease={runId:'one',expiresAt:new Date(now+60000).toISOString()};op.candidates['123']={id:'123',status:'ready',prepared:structuredClone(entry)};
 const blobs=new Map(),calls={put:0,get:0};const store={async putBlob(b){calls.put++;blobs.set(digest(b),b);return{hash:digest(b),bytes:b.length};},async getBlob(h){calls.get++;if(!blobs.has(h))throw Error('blob_checksum_failed');return blobs.get(h);},async transact(fn){const copy=structuredClone(state);const result=fn(copy);Object.assign(state,copy);return{result};}};
 return{store,state,entry,context,hydrated,adopted,image,blobs,calls};
}
const save=f=>saveRecognitionCheckpoint(f.store,f.entry,f.context,f.hydrated,f.adopted,'one',{clock:()=>now});
test('a different execution restores exact completed evidence and images without recognition or source reads',async()=>{
 const f=fixture();assert.equal(await save(f),true);const entry=structuredClone(f.state.metadata.hourly.candidates['123'].prepared);
 const restored=await readRecognitionCheckpoint(f.store,entry,f.context,{now:now+30000});assert.deepEqual(restored.adopted,f.adopted);assert.deepEqual(restored.hydrated,f.hydrated);assert.deepEqual(validateCheckpointImages(restored,[{bytes:f.image}]),f.adopted);assert.equal(f.calls.put,1);assert.equal(f.calls.get,1);
 assert.equal(entry.needsAnalysis,true);assert.equal(f.state.metadata.hourly.candidates['123'].analysisIntent,undefined);
});
test('changed source text, ordered images, price, library, model or deployed release invalidates reuse',async()=>{
 const changes=[f=>f.entry.capture.text='updated',f=>f.entry.capture.images[0].url+='?updated',f=>f.entry.row.askingPrice=600,f=>f.context.library='new',f=>f.context.config.model='new',f=>f.context.release='b'.repeat(64)];
 for(const change of changes){const f=fixture();await save(f);change(f);assert.equal(await readRecognitionCheckpoint(f.store,f.entry,f.context,{now}),null);assert.equal(f.calls.get,0);}
});
test('expired or future source observation never reuses old recognition',async()=>{for(const at of [now+86400001,now-1]){const f=fixture();await save(f);assert.equal(await readRecognitionCheckpoint(f.store,f.entry,f.context,{now:at}),null);}});
test('truncated, substituted or missing immutable evidence fails before any recognition can be used',async()=>{
 for(const action of [f=>f.blobs.clear(),f=>f.blobs.set(f.entry.recognitionCheckpoint.hash,Buffer.from('{}')),f=>f.entry.recognitionCheckpoint.bytes++]){const f=fixture();await save(f);action(f);await assert.rejects(readRecognitionCheckpoint(f.store,f.entry,f.context,{now}));}
});
test('restored reports cannot be applied to different image bytes',async()=>{const f=fixture();await save(f);const r=await readRecognitionCheckpoint(f.store,f.entry,f.context,{now});assert.throws(()=>validateCheckpointImages(r,[{bytes:Buffer.alloc(f.image.length)}]),/adopted_report_source/);});
test('partial recognition does not become a reusable completed checkpoint',async()=>{for(const change of [f=>f.adopted.images[0].status='partial',f=>f.adopted.images=[]]){const f=fixture();change(f);assert.equal(await save(f),false);assert.equal(f.calls.put,0);assert.equal(f.entry.recognitionCheckpoint,undefined);}});
test('lost lease, changed prepared source or prior delivery prevents checkpoint reference mutation',async()=>{
 for(const change of [f=>f.state.metadata.hourly.lease.runId='other',f=>f.state.metadata.hourly.candidates['123'].prepared.row.title='changed',f=>f.state.metadata.hourly.candidates['123'].status='published']){const f=fixture();change(f);await assert.rejects(save(f));assert.equal(f.entry.recognitionCheckpoint,undefined);assert.equal(f.state.metadata.hourly.candidates['123'].prepared.recognitionCheckpoint,undefined);}
});
test('oversize evidence retains normal processing without growing the root or exceeding blob limits',async()=>{const f=fixture();f.adopted.diagnostic='x'.repeat(5*1024*1024);assert.equal(await save(f),false);assert.equal(f.calls.put,0);});
test('pending supplemental review is saved as continuation, never as completed evidence',async()=>{
 const f=fixture();const image=f.adopted.images[0];image.status='partial';const checked=JSON.stringify(['support','one',[0,0,68,70]]),pending=JSON.stringify(['support','two',[1,1,69,71]]);image.skins={primaryStatus:'scanned_selected_routes',matches:[],fixedReview:{retryable:true,coverageComplete:false,sourceSha256:image.sourceSha256,reviewedCandidates:[checked],pendingCandidates:[pending]}};
 assert.equal(await save(f),true);assert.equal(f.entry.recognitionCheckpoint.continuation,true);assert.equal(f.entry.needsAnalysis,true);
 const saved=await readRecognitionCheckpoint(f.store,f.entry,f.context,{now});assert.equal(saved.adopted.images[0].status,'partial');assert.deepEqual(saved.adopted.images[0].skins.fixedReview.reviewedCandidates,[checked]);validateCheckpointImages(saved,[{bytes:f.image}]);
 image.status='completed';image.skins.fixedReview.retryable=false;image.skins.fixedReview.coverageComplete=true;
 assert.equal(await save(f),true);assert.equal(f.entry.recognitionCheckpoint.continuation,undefined);
});

test('supplementary fixed proof restores with the trusted local asset manifest, retaining all original proof checks',async()=>{const f=fixture(),assets=fixedAssetContext();assert(assets);const proof={libraryId:'skin-1',name:'one',route:'reference_supplement12',box:[1,2,30,40],originalBox:[1,2,30,40],inliers:16,assetManifestHash:assets.manifestHash,sourceSha256:digest(f.image),fixedBoxVerified:true,referenceSupplementPolicy:'additional-reference-preserve-confirmed-v1',referenceSupplementHash:assets.supplementHash,fullLibraryVerified:true,fullLibraryLead:4};f.adopted.referenceAssetManifestHash=assets.manifestHash;f.adopted.images[0].skins={matches:[proof]};await save(f);const restored=await readRecognitionCheckpoint(f.store,f.entry,f.context,{now});assert.deepEqual(validateCheckpointImages(restored,[{bytes:f.image}]),f.adopted);for(const mutate of[x=>x.assetManifestHash='a'.repeat(64),x=>x.referenceSupplementHash='b'.repeat(64),x=>x.fullLibraryLead=3,x=>x.originalBox=[0,0,30,40]]){const bad=structuredClone(restored);mutate(bad.adopted.images[0].skins.matches[0]);assert.throws(()=>validateCheckpointImages(bad,[{bytes:f.image}]),/adopted_fixed_proof_invalid/);}assert.throws(()=>validateCheckpointImages(restored,[{bytes:f.image}],{expectedFixedAssets:null}),/recognition_checkpoint_assets_unavailable/);});
test('legacy dense-only checkpoints with no fixed assets keep their original compatibility',async()=>{for(const manifest of[undefined,null]){const f=fixture();if(manifest===null)f.adopted.referenceAssetManifestHash=null;await save(f);const saved=await readRecognitionCheckpoint(f.store,f.entry,f.context,{now});assert.deepEqual(validateCheckpointImages(saved,[{bytes:f.image}],{expectedFixedAssets:null}),f.adopted);}});
