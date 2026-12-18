import fs from 'node:fs/promises';import assert from 'node:assert/strict';import {createHash} from 'node:crypto';
import {chromium} from './app/cloud-trial/node_modules/playwright/index.mjs';
import {readPublicPage} from './app/cloud-trial/stage1.mjs';
import {readScraplingDetail} from './app/scrapling/provider.mjs';
import {parseGift} from './app/gifts/core.mjs';
assert.equal(process.env.PAID_8591_ENABLED,'false');await fs.mkdir('probe-private',{recursive:true});
const browser=await chromium.launch({channel:'chrome',headless:true,timeout:30000}),context=await browser.newContext(),page=await context.newPage();let report;
try{
 const url='https://www.8591.com.tw/v3/mall/list/21738?searchGame=21738&searchType=10&post_time_sort=1';
 const list=await readPublicPage(page,url,'list',async()=>{},()=>new Date().toISOString(),{maxListScrolls:24,retryTransientList:true,browserVersion:browser.version(),retryPageFactory:()=>context.newPage()});assert.equal(list.status,'readable');assert(list.listings?.length);await fs.writeFile('probe-private/gift-list.private.json',JSON.stringify(list));
 const item=list.listings[0],capture=await readScraplingDetail(item.sourceUrl);assert.equal(capture.sourceIdentity.sourceReferenceId,item.id);assert.equal(createHash('sha256').update(Buffer.from(capture.sourceHtmlBase64,'base64')).digest('hex'),capture.scraplingEvidence.htmlSha256);await fs.writeFile('probe-private/gift-detail.private.json',JSON.stringify(capture));const gift=parseGift(capture);assert.equal(gift.id,item.id);report={status:'free_gift_source_verified',id:gift.id,price:gift.pagePriceTwd,classification:gift.classification,images:capture.images.length,listItems:list.listings.length,nativeSourceCalls:1,paidRequests:0,aiCalls:0,discordCalls:0,productionWrites:0};
}catch(error){report={status:'free_gift_source_requires_review',code:/^(?:gift_|scrapling_)[a-z0-9_]+$/.test(error.message??'')?error.message:'gift_probe_contract',paidRequests:0,aiCalls:0,discordCalls:0,productionWrites:0};process.exitCode=1;}
finally{await context.close();await browser.close();}
await fs.writeFile('probe-private/soak.private.json',JSON.stringify(report));console.log(JSON.stringify(report));
