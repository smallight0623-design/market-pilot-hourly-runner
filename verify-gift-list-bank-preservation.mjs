import fs from 'node:fs/promises';import assert from 'node:assert/strict';
import {R2Transport} from './app/cloud-state/r2-transport.mjs';
import {readVersion} from './app/configuration/versions.mjs';
import {assertGiftListRecognitionPreserved} from './gift-list-bank-policy.mjs';
const e=process.env,plan=JSON.parse(await fs.readFile('gift-list-release-plan.json'));
const t=new R2Transport({endpoint:e.R2_ENDPOINT,bucket:'market-pilot-state-trial',prefix:'i015-trial/hourly-live-v1',accessKeyId:e.R2_ACCESS_KEY_ID,secretAccessKey:e.R2_SECRET_ACCESS_KEY},{maxRequests:100,maxUploadBytes:1});
try {
 // No put/putIf interface is provided to the configuration reader.
 const config=await readVersion({get:(k,m)=>t.getConfig(k,m)});
 const manifest=JSON.parse(await fs.readFile('app/recognition/learned-assets.json'));
 const delta=JSON.parse(await fs.readFile('gift-list-delta-proof.json'));
 assertGiftListRecognitionPreserved(config,manifest,plan,delta);
 assert.equal(config.version.releaseHash,plan.before);
 console.log(JSON.stringify({status:'active_bank_preservation_verified',candidate:plan.after,baseline:plan.before,configurationRevision:config.version.revision,documentHash:config.version.documentHash,activeBank:plan.preserveActiveRecognitionBank,changedFiles:delta.changedFiles,productionWrites:0,sourceCalls:0,aiCalls:0,discordCalls:0}));
}finally{t.close();}
