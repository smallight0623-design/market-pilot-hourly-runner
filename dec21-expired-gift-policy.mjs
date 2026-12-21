import assert from 'node:assert/strict';
export function clearVerifiedExpiredGiftLease(data,{owner,expiresAt,now,ownerStatus}){
 assert.equal(ownerStatus,'completed','gift_owner_not_finished');assert.equal(owner,'gifts-50765373248');assert.equal(expiresAt,'2026-12-21T09:58:00.000Z');assert(Number.isFinite(now));
 const lease=data.metadata?.gifts?.lease;assert(lease,'gift_lease_missing');assert.equal(lease.runId,owner,'gift_owner_changed');assert.equal(lease.expiresAt,expiresAt,'gift_expiry_changed');assert(Number.isFinite(Date.parse(expiresAt))&&Date.parse(expiresAt)<now,'gift_lease_not_safely_expired');
 assert(!data.metadata.hourly?.lease&&!data.metadata.hourly?.collectionLease,'account_work_active');
 const expected=structuredClone(data);expected.metadata.gifts.lease=null;return expected;
}
