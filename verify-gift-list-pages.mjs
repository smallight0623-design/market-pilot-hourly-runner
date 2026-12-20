import fs from 'node:fs/promises';import assert from 'node:assert/strict';import{createHash}from'node:crypto';
import{chromium}from'./app/cloud-trial/node_modules/playwright/index.mjs';
import{readGiftPage,readGiftCatalogue}from'./app/gifts/listing.mjs';
const browser=await chromium.launch({channel:'chrome',headless:true,timeout:30000});
try{
 const context=await browser.newContext({locale:'zh-TW',timezoneId:'Asia/Taipei',viewport:{width:1280,height:900}}),saved=[];
 const save=async value=>{const bytes=Buffer.from(JSON.stringify(value)),hash=createHash('sha256').update(bytes).digest('hex');saved.push({hash,bytes:bytes.toString('base64')});return{hash};};
 const result=await readGiftCatalogue({save,readPage:async number=>{const page=await context.newPage();try{return await readGiftPage(page,number,{save});}finally{await page.close();}}});
 assert.equal(result.status,'readable');assert.equal(result.coverage.complete,true);assert.equal(result.listings.length,result.coverage.reportedTotal);assert.equal(new Set(result.listings.map(x=>x.id)).size,result.listings.length);
 assert(result.coverage.pages.every(p=>p.complete&&p.evidenceHash));
 const report={status:'gift_full_public_catalogue_verified',coverage:result.coverage,listings:result.listings,normalListNavigations:result.coverage.pages.length,sourceDetailCalls:0,paidRequests:0,aiCalls:0,discordCalls:0,productionWrites:0};
 await fs.mkdir('probe-private',{recursive:true});await fs.writeFile('probe-private/list-pages.private.json',JSON.stringify(report));await fs.writeFile('probe-private/list-page-captures.private.json',JSON.stringify(saved));console.log(JSON.stringify({...report,listings:undefined}));
}finally{await browser.close();}
