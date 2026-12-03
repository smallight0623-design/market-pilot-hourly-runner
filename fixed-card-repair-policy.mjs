import assert from 'node:assert/strict';
export const fields=m=>(m.embeds??[]).map(e=>({url:e.url,fields:(e.fields??[]).map(f=>({name:f.name,value:f.value,inline:f.inline??false}))}));
const media=m=>(m.embeds??[]).map(e=>['image','thumbnail'].map(k=>{if(!e[k])return null;const u=new URL(e[k].url);return u.origin+u.pathname;}));
const buttons=m=>(m.components??[]).map(c=>({type:c.type,components:(c.components??[]).map(b=>({type:b.type,custom_id:b.custom_id??null,url:b.url??null}))}));
export function assertCorrected(before,after,card,sourceUrl){
 const actual=fields(after).find(e=>e.url===sourceUrl),expected=fields(card).find(e=>e.url===sourceUrl);assert(actual&&expected,'source_embed_missing');assert.deepEqual(actual.fields,expected.fields,'card_fields_mismatch');
 assert.equal(after.content??'',before.content??'','message_content_changed');assert.deepEqual(media(after),media(before),'media_changed');assert.deepEqual(buttons(after),buttons(before),'buttons_changed');
 const original=(before.attachments??[]).map(a=>a.id).sort();assert(original.every(id=>(after.attachments??[]).some(a=>a.id===id)),'attachments_lost');
 const other=m=>fields(m).filter(e=>e.url!==sourceUrl);assert.deepEqual(other(after),other(before),'other_embeds_changed');
}
export function repairAction(status,visibleCorrect){
 if(visibleCorrect)return 'commit';
 if(status==='prepared')return 'patch';
 throw Error('uncertain_patch_requires_readback');
}
export function assertQuiescent(data,release){const o=data.metadata.hourly;assert.equal(o.publisherReleaseHash,release);assert(o.enabled);assert(!o.lease&&!o.collectionLease&&!data.metadata.gifts?.lease,'publisher_lease_active');}
