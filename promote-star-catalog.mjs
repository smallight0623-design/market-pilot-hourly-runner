import fs from 'node:fs/promises';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {S3Client,GetObjectCommand} from '@aws-sdk/client-s3';
import {downloadBundle} from './bootstrap.mjs';
import {promotionSteps} from './promotion-policy.mjs';
import {R2Transport} from './app/cloud-state/r2-transport.mjs';
import {ObjectSnapshotStore} from './app/cloud-state/object-store.mjs';
import {digest} from './app/cloud-state/storage.mjs';
import {readVersion,rebindRelease} from './app/configuration/versions.mjs';

const e=process.env,p=JSON.parse(await fs.readFile('star-catalog-plan.json')),rollback=e.PROMOTION_MODE==='rollback';
const sha=b=>createHash('sha256').update(b).digest('hex');
assert(['promote','rollback'].includes(e.PROMOTION_MODE));assert.equal(e.GITHUB_REPOSITORY,'smallight0623-design/market-pilot-hourly-runner');assert.equal(e.GITHUB_REF,'refs/heads/main');
for(const k of ['PAID_8591_ENABLED','PAID_FB_COLLECTION_ENABLED','FREE_8591_COLLECTION_ENABLED','FREE_8591_PUBLISH_ENABLED','FREE_GIFTS_ENABLED'])assert.equal(e[k],'false',k);
assert.equal(e.FB_APPROVED_PACKAGE_SHA,'71f5161c8b03dc92a0544fecfd790536cd4cf65a8e1ce95349b40063841a8217');assert.deepEqual(JSON.parse(e.FB_COLLECTION_LIMITS),{version:1,maxPostsPerRun:20,monthlyReservedRecords:5000});assert.equal(sha(Buffer.from(e.FB_OBSERVATION_TRIAL)),'7509df9fd30eeec314450d9122b3204f2b51ef925e5da79db917d8350319ae23');
assert.equal(sha(await fs.readFile('hourly-package.zip')),p.after);
const regression=(await fs.readFile('qualification/star-catalog-tests.log')).toString();
const tests=Number(regression.match(/^# tests (\d+)$/m)?.[1]);
assert(tests>=880 && tests===Number(regression.match(/^# pass (\d+)$/m)?.[1]) && /^# fail 0$/m.test(regression));
const proof=JSON.parse(await fs.readFile('qualification/independent-originals.json'));
assert.equal(proof.release,p.after);
const target=JSON.parse(await fs.readFile('qualification/independent-target.json'));
assert.equal(target.release,p.after);
assert.equal(target.id,p.reviewCase.id);
assert.equal(target.imageSha,p.reviewCase.imageSha);
assert.equal(target.report.complete,true);
assert.equal(target.report.timedOut,false);
assert(target.report.images[0].skins.independentReview.reviewedCandidates.length>32);
assert.deepEqual(target.additions,[]);
const star=JSON.parse(await fs.readFile('qualification/star-catalog-target.json'));
assert.equal(star.release,p.after);
assert.deepEqual(star.bank,p.starBank);
assert.deepEqual(star.images,p.starImageHashes);
assert(star.descriptorsPreserved&&star.showcaseVerified&&star.proficiencyRejected&&star.denseReviewPreserved);
assert(proof.titleVerified);
assert(proof.noSellerTextUsed);
assert.equal(proof.dense.arrayIdentityVerified,true);
assert.deepEqual(proof.dense.hits,['莫拉 朽木白哉','牛魔王 奔雷神使']);
assert.equal(proof.dense.expiredDoesNotInvalidateMatches,true);
assert.deepEqual(proof.collage.sectionSizes,[2,1,3,1]);
assert.equal(proof.collage.target,'牛魔王 奔雷神使');
assert.equal(proof.collage.unrecognizedTest.reason,'insufficient_geometric_matches');
assert.equal(proof.collage.negativeControls,3);
assert.equal(proof.collage.nonBlockingReviewVerified,true);
assert(proof.results['2421287336'].matches.some(m=>m.name==='亥犽 次元突破'&&m.cellVariantReferenceId&&m.stableVotes>=2));
assert(proof.results['2421292886'].matches.some(m=>m.name==='亥犽 次元突破'&&m.cellVariantReferenceId&&m.stableVotes>=2));
assert.equal(proof.results['2421281720'].targetCount,0);
assert.equal(proof.results['2421090904'].targetCount,1);
assert.equal(proof.results['2421220736'].redCellRetained,true);
assert(proof.results['2421290257'].matches.some(m=>m.name==='筱清 蜜莉姆·拿渥'));
assert(proof.results['2421290176'].matches.some(m=>m.name==='勇 江戶川柯南'));
async function github(path){
  const response=await fetch('https://api.github.com/repos/'+e.GITHUB_REPOSITORY+path,{headers:{Authorization:'Bearer '+e.GITHUB_TOKEN,'User-Agent':'market-pilot-guarded-promotion'},signal:AbortSignal.timeout(15000),redirect:'error'});
  assert(response.ok,'github_read_failed');
  return response.json();
}
assert(/^\d+$/.test(e.QUALIFICATION_RUN));
const run=await github('/actions/runs/'+e.QUALIFICATION_RUN);
assert.equal(run.path,'.github/workflows/star-catalog-qualify.yml');
assert.equal(run.head_branch,'main');
assert.equal(run.conclusion,'success');
const manifest=await github('/contents/star-catalog-plan.json?ref='+run.head_sha);
assert.deepEqual(JSON.parse(Buffer.from(manifest.content,'base64')),p);
assert.equal(e.ACCOUNT_ANALYSIS_CADENCE,'30');

assert.equal((await github('/actions/workflows/hourly-push.yml')).state,'disabled_manually');
for(const w of ['hourly-push.yml','facebook-resume.yml','free-analysis-canary.yml','remote-recognition-pool.yml','remote-list-pool.yml','remote-detail-pool.yml','remote-publication-pool.yml'])assert((await github('/actions/workflows/'+w+'/runs?per_page=100')).workflow_runs.every(r=>r.status==='completed'),'formal_work_active');
const client=new S3Client({endpoint:e.R2_ENDPOINT,region:'auto',forcePathStyle:true,maxAttempts:1,credentials:{accessKeyId:e.R2_ACCESS_KEY_ID,secretAccessKey:e.R2_SECRET_ACCESS_KEY}});
const prefix='i015-trial/hourly-live-v1/',bucket='market-pilot-state-trial';
async function get(key,max=32*1024*1024){const o=await client.send(new GetObjectCommand({Bucket:bucket,Key:prefix+key}));assert(o.ContentLength<=max);return Buffer.from(await o.Body.transformToByteArray());}
try{
  const control=JSON.parse(await get('console-monitor-v1/current.json',8192));assert.equal(control.paused,false);assert.equal(control.projects['aov-8591'],true);assert.equal(control.projects['facebook-feed'],true);
  const raw=await get('facebook-feed-v1/state.json');let fb=JSON.parse(raw);
  if(fb.format==='fb-delta-v1'){
    await downloadBundle({...e,APPROVED_PACKAGE_SHA:'bf9ff02d6ed3603726dacf32674bccfe467d2eb643509ba16b8e9a660f90a35d'},{output:'fb-verified-decoder.mjs'});
    const {decodeCheckpoint}=await import('./fb-verified-decoder.mjs');fb=await decodeCheckpoint(raw,key=>get(key));
  }
  assert.equal(fb.version,1);assert(!fb.lease,'facebook_lease_active');
  const transport=new R2Transport({endpoint:e.R2_ENDPOINT,bucket,prefix:'i015-trial/hourly-live-v1',accessKeyId:e.R2_ACCESS_KEY_ID,secretAccessKey:e.R2_SECRET_ACCESS_KEY},{maxRequests:2400,maxUploadBytes:160*1024*1024});
  try{
    const store=new ObjectSnapshotStore(transport,{compressSnapshots:true,cacheSnapshots:true,reuseOwnedSegments:true,serializeCommits:true,maxBlobCacheBytes:32*1024*1024}),state=await store.read(),o=state.data.metadata.hourly,ct={get:(k,m)=>transport.getConfig(k,m),putIf:(k,b,c)=>transport.putConfig(k,b,c)},config=await readVersion(ct);
    assert(!state.data.metadata.gifts?.lease);
    const before=rollback?p.after:p.before,after=rollback?p.before:p.after,steps=promotionSteps({before,after,publisher:o.publisherReleaseHash,configuration:config.version.releaseHash,lease:o.lease,collectionLease:o.collectionLease,enabled:o.enabled});
    if(steps.rebindConfiguration)await rebindRelease(ct,{expectedOldRelease:before,newRelease:after,expectedHeadHash:config.head.hash});
    const checked=await readVersion(ct,{expectedReleaseHash:after});assert.equal(checked.version.documentHash,config.version.documentHash);
    if(steps.rebindPublisher)await store.transact(data=>{assert.equal(digest(data),digest(state.data));assert(!data.metadata.gifts?.lease);assert(!data.metadata.hourly.lease&&!data.metadata.hourly.collectionLease);data.metadata.hourly.publisherReleaseHash=after;},{expectedRevision:state.revision});
    const verified=await store.read(),expected=structuredClone(state.data);expected.metadata.hourly.publisherReleaseHash=after;assert.equal(digest(verified.data),digest(expected));
    assert.equal(sha(await get('facebook-feed-v1/state.json')),sha(raw),'facebook_state_changed');
    console.log(JSON.stringify({status:'independent_review_bindings_verified',release:after,configurationRevision:checked.version.revision,documentHash:checked.version.documentHash,businessDataPreserved:true,facebookStatePreserved:true,pinSwitchRequired:true}));
  }finally{transport.close();}
}finally{client.destroy();}
