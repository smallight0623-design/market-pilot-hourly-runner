import assert from 'node:assert/strict';
export function assertOceanQualification(p,r){
 assert.equal(r.status,'ocean_review_regression_verified');assert.equal(r.candidate,p.after);assert.equal(r.baseline,p.before);assert.deepEqual(r.changed,p.allowedChanges);
 assert.equal(r.sourceSha256,'de096d7fdeb4db6dddc965cab2ee1a7bc89468c4b0ae047cdf7e1aad15e104e4');
 for(const k of ['version','metadataHash','npzHash','fingerprint'])assert.equal(r.bankIdentity?.[k],p.activeBank[k]);
 assert.equal(r.bankIdentity.referenceCount,1140);assert.equal(r.negativeCells,51);assert.equal(r.falsePositives,0);assert.equal(r.originalMatchesPreserved,true);
 assert(Number.isFinite(r.parentPlusChildRssUpperBoundKiB)&&r.parentPlusChildRssUpperBoundKiB<3*1024*1024);
 assert(r.slices.length>0&&r.slices.at(-1).coverageComplete===true&&r.slices.at(-1).retryable===false);
 const m=r.positive;assert.equal(m.libraryId,'intake-c4b12ba39c0579929845e80f');assert.equal(m.sourceSha256,r.sourceSha256);assert.deepEqual(m.box,[139,394,207,464]);assert.deepEqual(m.originalBox,m.box);
 assert.equal(m.route,'reference_supplement12');assert.equal(m.fixedBoxVerified,true);assert.equal(m.fullLibraryVerified,true);assert(Number.isInteger(m.inliers)&&m.inliers>=12&&Number.isInteger(m.fullLibraryLead)&&m.fullLibraryLead>=4);
 for(const k of ['sourceCalls','paidRequests','aiCalls','discordCalls','productionWrites'])assert.equal(r[k],0);
}
