import assert from 'node:assert/strict';
export const recoveryIds=['2421208027','2421208102','2421208231','2421208283'];
export const sourceOwner='collect-50594047440';
export const sourceRelease='c818b423c347217bd67206149a87bc2a1137a7e4df26ad3e63dd80c606c55587';
export function recoverySources(data,now,{owner=null}={}){
 const op=data.metadata?.hourly;assert.equal(op?.publisherReleaseHash,sourceRelease);assert.equal(op.enabled,true);
 const lease=op.collectionLease;if(lease&&Date.parse(lease.expiresAt)>now)assert.equal(lease.runId,owner,'active_collector');
 return recoveryIds.map(id=>{
  const candidate=op.candidates?.[id];assert(candidate?.status==='pending'||candidate?.status==='awaiting_route'&&candidate.sourceRecovery?.owner==='cache-recovery-50598107654','candidate_changed');assert(!candidate.prepared);assert(!op.records?.[id]?.messageId,'already_published');
  assert(!Object.values(op.outbox??{}).some(x=>x.id===id&&['started','unknown','confirmed'].includes(x.status)),'delivery_already_exists');
  const rows=Object.values(op.freeDetailRequests??{}).filter(x=>x.id===id);assert(!rows.some(x=>['started','unknown'].includes(x.status)),'source_uncertain');
  const request=rows.find(x=>x.runId===sourceOwner&&x.status==='received'&&x.provider==='scrapling'&&x.paid===false);
  assert(request,'verified_source_missing');assert.match(request.evidenceHash,/^[a-f0-9]{64}$/);assert(now-Date.parse(request.at)>=0&&now-Date.parse(request.at)<86400000,'source_stale');
  return {id,url:candidate.sourceUrl,request:structuredClone(request)};
 });
}
