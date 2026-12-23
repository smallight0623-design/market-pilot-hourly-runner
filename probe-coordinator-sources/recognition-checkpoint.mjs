import {digest,canonical} from '../cloud-state/storage.mjs';
import {validateAdoptedReport,pendingFixedReview} from '../recognition/runtime.mjs';
import {fixedAssetContext} from '../recognition/fixed-proof.mjs';
import {assertRun} from './policy.mjs';

const maxBytes=5*1024*1024;
const identity=(entry,context)=>digest({version:1,row:entry.row,capture:entry.capture,publishedAt:entry.publishedAt,requestReason:entry.requestReason??null,context});
const imageUrls=entry=>[...new Set(entry.capture.images.map(i=>i.url))].slice(0,20);
const resumableImage=i=>i.status==='completed'||i.status==='partial'&&i.skins?.fixedReview?.retryable===true&&['completed','scanned_selected_routes'].includes(i.skins?.primaryStatus);
function validate(value,entry,key){
 if(value?.version!==1||value.key!==key||!Array.isArray(value.hydrated?.images)||!value.hydrated.images.length||JSON.stringify(value.hydrated.images.map(i=>i.url))!==JSON.stringify(imageUrls(entry))||value.hydrated.images.some(i=>!/^[a-f0-9]{64}$/.test(i.sha256??''))||!Number.isSafeInteger(value.hydrated.totalBytes)||value.hydrated.totalBytes<1||value.hydrated.totalBytes>40*1024*1024)throw Error('recognition_checkpoint_invalid');
 const report=value.adopted;
 if(report?.version!==1||report.method!=='adopted-local-v1'||report.networkCalls!==0||report.images?.length!==value.hydrated.images.length||report.images.some((i,n)=>!resumableImage(i)||i.imageIndex!==n+1||i.sourceSha256!==value.hydrated.images[n].sha256))throw Error('recognition_checkpoint_incomplete');
 return value;
}
export async function readRecognitionCheckpoint(store,entry,context,{now=Date.now()}={}){
 const ref=entry.recognitionCheckpoint,key=identity(entry,context),observed=Date.parse(entry.capture.observedAt);
 if(!ref||ref.version!==1||ref.key!==key||!Number.isFinite(observed)||observed>now||now-observed>86400000)return null;
 if(!/^[a-f0-9]{64}$/.test(ref.hash??'')||!Number.isSafeInteger(ref.bytes)||ref.bytes<1||ref.bytes>maxBytes)throw Error('recognition_checkpoint_reference_invalid');
 const bytes=await store.getBlob(ref.hash);
 if(bytes.length!==ref.bytes||digest(bytes)!==ref.hash)throw Error('recognition_checkpoint_checksum_failed');
 return validate(JSON.parse(bytes.toString()),entry,key);
}
export function validateCheckpointImages(value,originals,{expectedSkinBank=null,expectedFixedAssets=fixedAssetContext()}={}){
 if(originals.reduce((n,i)=>n+i.bytes.length,0)!==value.hydrated.totalBytes)throw Error('recognition_checkpoint_image_size');
 const report=value.adopted,needsAssets=typeof report.referenceAssetManifestHash==='string'||report.images.some(i=>i.skins?.matches?.some(m=>['reference_supplement12','learned_fixed16'].includes(m.route)));
 if(needsAssets&&!expectedFixedAssets)throw Error('recognition_checkpoint_assets_unavailable');
 validateAdoptedReport(report,originals,expectedSkinBank,needsAssets?expectedFixedAssets:null);
 return value.adopted;
}
export async function saveRecognitionCheckpoint(store,entry,context,hydrated,adopted,runId,{clock=Date.now}={}){
 // Partial scans keep the ordinary fresh-recognition route on the next run.
 if(!adopted||adopted.images?.length!==hydrated.images.length||!adopted.images.length||adopted.images.some(i=>!resumableImage(i)))return false;
 const key=identity(entry,context),value=validate({version:1,key,hydrated,adopted},entry,key),bytes=Buffer.from(JSON.stringify(canonical(JSON.parse(JSON.stringify(value)))));
 if(bytes.length>maxBytes)return false;
 const blob=await store.putBlob(bytes),ref={version:1,key,hash:blob.hash,bytes:bytes.length,...(pendingFixedReview(adopted)?{continuation:true}:{})};
 await store.transact(state=>{
  assertRun(state,runId,clock());
  const c=state.metadata.hourly.candidates[entry.row.id];
  if(c?.status!=='ready'||!c.prepared?.needsAnalysis||identity(c.prepared,context)!==key)throw Error('recognition_checkpoint_source_changed');
  c.prepared.recognitionCheckpoint=ref;
 });
 entry.recognitionCheckpoint=ref;
 return true;
}
