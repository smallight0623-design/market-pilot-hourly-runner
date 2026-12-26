import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {downloadBundle} from './bootstrap.mjs';
import {R2Transport} from './app/cloud-state/r2-transport.mjs';

const root = 'shop-retry-inputs';
const planHash = '80c056e3296d240e1cda35997fd9778e57b47b8eafcc7cbd1186d25f84965fdd';
const controlHash = 'd0e2df68474353e99e58a4a06370a479c5369905742a7687d868fdb718052374';
const historical = {
  '2421281296': '3d355ad180f00e1747dd52121361e7fc27b721680b5f359335d351ba77edcec1',
  '2421282076': '0cc93318dac3e669f0c87a6132566a132efd5d56c165b454d8d410cbeb7651a5',
  '2421282095': '14c70d345708cb3654c20a09ed2372532d9dd73546dd8c57b5477672b758b755'
};
const config = JSON.parse(await fs.readFile('shop-retry-plan.json'));
const download = (hash, output) => downloadBundle({...process.env,APPROVED_PACKAGE_SHA:hash},{output:root+'/'+output});
await fs.mkdir(root, {recursive:true});
const plans=[];
for (const [index, hash] of [planHash,controlHash].entries()) {
  const filename='plan-'+index+'.json';
  await download(hash,filename);
  plans.push(JSON.parse(await fs.readFile(root+'/'+filename)));
}
for (const [id, indices] of [['2421281296',[19]],['2421282076',[1,2]],['2421282095',[1,2]]]) {
  const assignment = plans.flatMap(plan=>plan.assignments).find(row=>row.id===id);
  assert(assignment,'missing_historical_assignment');
  const reportFile='report-'+id+'.json';
  await download(historical[id],reportFile);
  const evidence=JSON.parse(await fs.readFile(root+'/'+reportFile));
  assert.equal(evidence.taskId,assignment.task.taskId);
  assert.equal(evidence.assignmentId,assignment.claim.assignmentId);
  assert(evidence.report.complete);
  await fs.writeFile(root+'/dec26-retry-'+id+'-historical.private.json',JSON.stringify(evidence.report));
  await Promise.all(indices.map(index=>download(assignment.task.images[index-1].sha256,'dec26-retry-'+id+'-'+index+'.private.webp')));
}
const bank=plans[0].bank;
assert.deepEqual(bank,plans[1].bank);
assert.equal(config.executionPolicy,'bounded-same-run-shop-scan-resume-v1');
const env=process.env;
const transport=new R2Transport({endpoint:env.R2_ENDPOINT,bucket:'market-pilot-state-trial',prefix:'i015-trial/hourly-live-v1',accessKeyId:env.R2_ACCESS_KEY_ID,secretAccessKey:env.R2_SECRET_ACCESS_KEY},{maxRequests:10});
try {
  for (const [hash, ext, limit] of [[bank.metadataHash,'json',1024*1024],[bank.npzHash,'npz',40*1024*1024]]) {
    const object=await transport.getCatalog('console-catalog-v1/features/'+hash+'.'+ext,limit);
    assert(object && createHash('sha256').update(object.bytes).digest('hex')===hash,'historical_bank_identity');
    await fs.writeFile(root+'/reference-bank.'+ext,object.bytes);
  }
} finally {
  transport.close();
}
