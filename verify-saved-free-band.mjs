import fs from 'node:fs/promises';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {gunzipSync} from 'node:zlib';
const ids=['2421177677','2421177607','2421177563'], sha=b=>createHash('sha256').update(b).digest('hex');
import {R2Transport} from './app/cloud-state/r2-transport.mjs';
import {ObjectSnapshotStore} from './app/cloud-state/object-store.mjs';
const e=process.env;for(const k of ['PAID_8591_ENABLED','FREE_8591_COLLECTION_ENABLED','FREE_8591_PUBLISH_ENABLED'])assert.equal(e[k],'false');assert.equal(e.GITHUB_RUN_ATTEMPT,'1');
const t=new R2Transport({endpoint:e.R2_ENDPOINT,bucket:'market-pilot-state-trial',prefix:'i015-trial/hourly-live-v1',accessKeyId:e.R2_ACCESS_KEY_ID,secretAccessKey:e.R2_SECRET_ACCESS_KEY},{maxRequests:2000,maxUploadBytes:300*1024*1024});
async function get(k){const r=await t.get(k,40*1024*1024);assert(r);return r.bytes;}
try{
const unpack=b=>JSON.parse(b[0]===31?gunzipSync(b):b);
async function revision(h){const b=await get('revisions/'+h.revision+'-'+h.hash+'.json');assert.equal(sha(b),h.hash);return unpack(b);}
const head=JSON.parse(await get('HEAD.json')),after=await revision(head);assert.equal(after.revision,62368);let before=after;
while(before.revision>62360)before=await revision(before.parent);assert.equal(before.revision,62360);
const ao=after.data.metadata.hourly,bo=before.data.metadata.hourly;
assert(!ao.lease&&!ao.collectionLease&&!after.data.metadata.gifts?.lease);
for(const table of ['records','outbox','calculations','runs'])assert.deepEqual(after.snapshotSegments.filter(s=>s.table===table),before.snapshotSegments.filter(s=>s.table===table),table);
for(const key of ['scrappeyRequests','publisherReleaseHash'])assert.deepEqual(ao[key],bo[key],key);
async function table(root,name,onlyIds=null){const out={...root.data.metadata.hourly[name]};for(const d of root.snapshotSegments.filter(d=>d.table===name&&(!onlyIds||onlyIds.some(id=>sha(id).startsWith(d.bucket))))){const b=await get('blobs/'+d.hash+'.blob');assert.equal(sha(b),d.hash);Object.assign(out,JSON.parse(gunzipSync(b,{maxOutputLength:d.rawBytes})));}return out;}
const [ab,bb,cs]=await Promise.all([table(after,'budgets'),table(before,'budgets'),table(after,'candidates',ids)]);
for(const day of new Set([...Object.keys(ab),...Object.keys(bb)]))assert.deepEqual(ab[day]?.analyses??[],bb[day]?.analyses??[],'analysis_budget_'+day);
assert(!bb['2026-12-18']);assert.deepEqual(ab['2026-12-18'].listings,ids);assert.deepEqual(ab['2026-12-18'].details.map(x=>x.id),ids);assert.equal(ab['2026-12-18'].analyses.length,0);
const results=[];
for(const id of ids){const c=cs[id],r=Object.values(ao.freeDetailRequests).find(x=>x.id===id);assert.equal(c.status,'ready');assert.equal(r.status,'received');assert.equal(r.runId,'backfill-gap-50101820068');assert.equal(c.prepared.needsAnalysis,true);const b=await get('blobs/'+r.evidenceHash+'.blob');assert.equal(sha(b),r.evidenceHash);const capture=JSON.parse(b);assert.equal(capture.sourceIdentity.sourceReferenceId,id);assert.equal(capture.scraplingEvidence.mainProductGalleryVerified,true);const html=await get('blobs/'+capture.scraplingEvidence.htmlEvidenceHash+'.blob');assert.equal(sha(html),capture.scraplingEvidence.htmlSha256);assert.equal(c.prepared.capture.scraplingEvidence.htmlEvidenceHash,capture.scraplingEvidence.htmlEvidenceHash);results.push({id,price:c.prepared.row.askingPrice,images:capture.images.length,evidenceHash:r.evidenceHash});}
const proof={status:'saved_gap_verified',beforeRevision:before.revision,afterRevision:after.revision,afterRootHash:head.hash,results,sourceCalls:0,aiCalls:0,discordCalls:0,productionWrites:0,existingRecordsAndReceiptsUnchanged:true,analysisBudgetsUnchanged:true,onlyNewEmptyAnalysisDayAdded:true};const store=new ObjectSnapshotStore(t,{compressSnapshots:true,cacheSnapshots:true,maxBlobCacheBytes:32*1024*1024,serializeCommits:true}),saved=await store.putBlob(Buffer.from(JSON.stringify(proof)));
await store.transact(data=>{const o=data.metadata.hourly;assert(!o.lease&&!o.collectionLease&&!data.metadata.gifts?.lease);assert.equal(o.freeBandBackfill.owner,'backfill-gap-50101820068');assert.equal(o.freeBandBackfill.phase,'started');o.freeBandBackfill={...o.freeBandBackfill,phase:'verified',verificationProofHash:saved.hash,verificationRunId:e.GITHUB_RUN_ID,completedAt:new Date().toISOString(),results};},{expectedRevision:62368});
console.log(JSON.stringify({...proof,status:'saved_gap_verified_and_marked',verificationProofHash:saved.hash,onlyMaintenanceMarkerWritten:true}));
}finally{t.close();}

