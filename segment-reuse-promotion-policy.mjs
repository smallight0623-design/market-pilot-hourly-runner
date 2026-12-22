import assert from 'node:assert/strict';
export const segmentReuseChanges=['cloud-state/object-store.mjs','cloud-state/snapshot-segments.mjs','cloud-state/verified-segment-reuse.mjs','cloud-state/verified-segment-reuse.test.mjs','hourly/interleaved.test.mjs','hourly/main.mjs','recognition-release-manifest.json'];
export function assertSegmentReuseQualification(p,r){
 assert.equal(r.version,1);assert.equal(r.status,'segment_reuse_and_parallel_recognition_qualified');assert.equal(r.candidate,p.after);assert.equal(r.baseline,p.before);assert.equal(r.delta,p.delta);assert.equal(r.qualificationRun,p.qualificationRun);assert.equal(r.qualificationHead,p.qualificationHead);
 assert.deepEqual([...p.allowedChanges].sort(),segmentReuseChanges);assert.deepEqual(r.changed,p.allowedChanges);assert(r.tests>=529&&r.tests===r.passed);assert.equal(r.pythonTestsPassed,true);
 const b=r.benchmark;assert.equal(b.status,'offline_verified_segment_reuse_benchmark');assert(b.sameFinalState&&b.gateOccupancyReduced&&b.totalTimeNotRegressed&&b.deploymentEligible);assert(Number.isFinite(b.afterElapsedMs)&&b.afterElapsedMs>0&&b.afterElapsedMs<b.beforeElapsedMs);assert(Number.isFinite(b.afterHeldMs)&&b.afterHeldMs>0&&b.afterHeldMs<b.beforeHeldMs);assert(Number.isFinite(b.maxRssKiB)&&b.maxRssKiB>0&&b.maxRssKiB<3*1024*1024);
 const a=r.recognition;assert.equal(a.status,'parallel_recognition_exactly_matched');assert.equal(a.resultsIdentical,true);assert.equal(a.fixtures,4);
 for(const value of [r,b,a])for(const k of ['sourceCalls','paidRequests','aiCalls','discordCalls','productionWrites'])assert.equal(value[k],0);
}
