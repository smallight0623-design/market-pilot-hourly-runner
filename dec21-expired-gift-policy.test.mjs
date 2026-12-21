import test from'node:test';import assert from'node:assert/strict';import{clearVerifiedExpiredGiftLease as clear}from'./dec21-expired-gift-policy.mjs';
const owner='gifts-50765373248',expiresAt='2026-12-21T09:58:00.000Z';
const state=()=>({metadata:{hourly:{lease:null,collectionLease:null,records:{preserve:true}},gifts:{lease:{runId:owner,expiresAt},runs:{preserve:true}}}});
const opts=()=>({owner,expiresAt,now:Date.parse(expiresAt)+1,ownerStatus:'completed'});
test('only this confirmed finished and expired owner can be cleared without changing records',()=>{const s=state(),before=structuredClone(s),out=clear(s,opts());assert.deepEqual(s,before);before.metadata.gifts.lease=null;assert.deepEqual(out,before);});
test('active owner, fresh lease, other identity or active account work refuse cleanup',()=>{for(const change of [(s,o)=>o.ownerStatus='in_progress',(s,o)=>o.now=Date.parse(expiresAt),(s,o)=>o.owner='other',(s,o)=>s.metadata.gifts.lease.runId='other',(s,o)=>s.metadata.hourly.lease={},(s,o)=>s.metadata.hourly.collectionLease={}]){const s=state(),o=opts();change(s,o);assert.throws(()=>clear(s,o));}});
