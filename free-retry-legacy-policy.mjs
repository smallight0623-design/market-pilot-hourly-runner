import assert from'node:assert/strict';
export const legacyId='2421224087',legacyKeys=['collect-50801032435:2421224087:0','collect-50801032435:2421224087:1'];
export function legacyGrant(op,now,digest){
 assert(!op.lease&&!op.collectionLease,'workers_active');assert(!op.freeDetailRecoveries?.[legacyId],'grant_already_issued');assert(!op.records?.[legacyId],'record_already_exists');assert(!Object.values(op.outbox??{}).some(e=>e.id===legacyId),'delivery_already_exists');
 const c=op.candidates?.[legacyId];assert.equal(c?.status,'outside_window_or_date_unknown');assert.equal(c.sourceUrl,'https://www.8591.com.tw/v3/mall/detail/'+legacyId);
 const entries=legacyKeys.map(k=>[k,op.freeDetailRequests?.[k]]);assert.equal(Object.values(op.freeDetailRequests??{}).filter(r=>r.id===legacyId).length,2);
 for(const[,r]of entries){assert.equal(r?.id,legacyId);assert.equal(r.provider,'scrapling');assert.equal(r.paid,false);assert.equal(r.status,'failed');assert.equal(r.code,'scrapling_http_201');assert.equal(r.scheduledFor,'2026-12-21T12:30:00.000Z');assert.equal(r.publicationEvidence?.productId,legacyId);assert.equal(r.publicationEvidence.observedAt,'2026-12-21T12:35:44.324Z');assert.equal(r.publicationEvidence.raw,'5分鐘前');assert(now-Date.parse(r.at)>=0&&now-Date.parse(r.at)<86400000);}
 const expiresAt='2026-12-22T12:30:00.000Z';assert(now<Date.parse(expiresAt));return{version:1,id:legacyId,maxAdditionalRequests:1,requestKeys:legacyKeys,requestHash:digest(entries),issuedAt:new Date(now).toISOString(),expiresAt,reason:'user_authorized_exact_legacy_free_retry_recovery'};
}
