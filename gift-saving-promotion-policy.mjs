import assert from 'node:assert/strict';
export function assertGiftSavingQualification(plan,proof){
 assert.equal(proof.status,'gift_scoped_saving_verified');assert.equal(proof.candidate,plan.after);assert.equal(proof.baseline,plan.before);assert.deepEqual(proof.changed,plan.allowedChanges);
 assert.deepEqual([...plan.allowedChanges].sort(),['gifts/main.mjs','gifts/snapshot-store.mjs','gifts/snapshot-store.test.mjs','recognition-release-manifest.json']);
 assert.equal(proof.identicalGiftState,true);const a=proof.after,b=proof.before;assert.equal(a.mode,'after');assert.equal(b.mode,'before');assert.match(a.finalGiftHash,/^[a-f0-9]{64}$/);assert.equal(a.finalGiftHash,b.finalGiftHash);
 for(const x of [a,b]){assert.equal(x.status,'gift_scoped_full_state_batch_verified');assert.equal(x.items,20);assert.equal(x.simulatedProviderReplies,20);assert.equal(x.simulatedDeliveries,20);assert.equal(x.continuationDuplicateDeliveries,0);assert.equal(x.reservations,20);assert(x.usage.requests+256<4999);assert(x.maxRssKiB<3*1024*1024);for(const k of ['sourceCalls','paidRequests','aiCalls','discordCalls','productionWrites'])assert.equal(x[k],0);}
 assert(a.usage.requests<b.usage.requests);assert(a.elapsedSeconds<b.elapsedSeconds);assert(a.scopedStorage.retainedHistorySegments>0);assert(a.scopedStorage.unchangedBudgetSavesAvoided>0);
 for(const k of ['sourceCalls','paidRequests','aiCalls','discordCalls','productionWrites'])assert.equal(proof[k],0);
}
