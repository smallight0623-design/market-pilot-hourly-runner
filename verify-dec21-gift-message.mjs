import fs from 'node:fs/promises';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {R2Transport} from './app/cloud-state/r2-transport.mjs';
import {createGiftStateView} from './app/gifts/state-view.mjs';
import {decodeRoutes,routingKey} from './app/gifts/routing.mjs';
import {giftCard} from './app/gifts/core.mjs';
import {readbackImageNames} from './app/facebook/discord-transport.mjs';
import {hasGiftFavoriteButton} from './app/gifts/favorites.mjs';
const e=process.env;assert.equal(e.PAID_8591_ENABLED,'false');
const t=new R2Transport({endpoint:e.R2_ENDPOINT,bucket:'market-pilot-state-trial',prefix:'i015-trial/hourly-live-v1',accessKeyId:e.R2_ACCESS_KEY_ID,secretAccessKey:e.R2_SECRET_ACCESS_KEY},{maxRequests:8,maxUploadBytes:1});
try{
 const gifts=await createGiftStateView(t)(),id='2421220422',receipt=gifts.receipts[id],row=gifts.rows[id];
 assert.equal(receipt.status,'sent');assert.equal(receipt.messageId,'1584482421276151841');assert.equal(receipt.runId,'gifts-50756444274');assert(row);
 const object=await t.getGiftsRoute(routingKey,524288),registry=JSON.parse(object.bytes),route=decodeRoutes(registry,e.DISCORD_ROUTING_KEY,'1563256161707364382').find(r=>r.id===registry.active['gifts-feed']);
 assert(route);assert.equal(route.channelId,receipt.channelId);
 const response=await fetch(route.url+'/messages/'+receipt.messageId,{method:'GET',redirect:'error',signal:AbortSignal.timeout(20000)});assert.equal(response.status,200,'gift_message_get_failed');
 const message=await response.json(),expected=giftCard(row).embeds[0],actual=message.embeds?.[0];
 assert.equal(message.id,receipt.messageId);assert.equal(message.channel_id,receipt.channelId);assert.equal(message.webhook_id,new URL(route.url).pathname.split('/').at(-2));
 for(const key of ['title','url'])assert.equal(actual[key],expected[key],key);
 assert.deepEqual(actual.fields.map(({name,value,inline})=>({name,value,inline:!!inline})),expected.fields.map(({name,value,inline})=>({name,value,inline:!!inline})));
 // Existing embeds can reference an external HTTPS image with no attachment.
 const names=readbackImageNames(message);assert.equal(row.images.length,2);
 for(let i=0;i<row.images.length;i++)assert([...names].some(n=>new RegExp('^gift-'+i+'\\.(jpg|png|webp)$').test(n)),'gift_uploaded_image_missing');
 assert.equal(message.embeds.filter(x=>x.image&&x.url===row.sourceUrl).length,2);assert(hasGiftFavoriteButton(message,id));
 assert(actual.image?.url);assert.equal(new URL(actual.image.url).protocol,'https:');
 const proof={status:'gift_original_message_verified',id,messageId:message.id,channelId:message.channel_id,sentAt:receipt.sentAt,existingMessageIdPreserved:true,titleFieldsImagesVerified:true,messageHash:createHash('sha256').update(JSON.stringify(message)).digest('hex'),sourceCalls:0,paidRequests:0,aiCalls:0,discordGets:1,discordWrites:0,productionWrites:0};
 await fs.mkdir('probe-private',{recursive:true});await fs.writeFile('probe-private/soak.private.json',JSON.stringify(proof));console.log(JSON.stringify(proof));
}finally{t.close();}
