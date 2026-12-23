import assert from'node:assert/strict';import{createHash}from'node:crypto';
const hash=b=>createHash('sha256').update(b).digest('hex'),limit=5*1024*1024;
// Broker-only capability: accepts hashes/bytes, never keys, paths or mutable HEADs.
export function createBlobCapability(store,{maxCalls=120,maxUploadBytes=40*1024*1024}={}){
 const usage={calls:0,uploadBytes:0,reads:0,puts:0};
 async function handle(message){
  assert(Number.isSafeInteger(message?.id)&&message.id>0&&message.id<10000,'blob_rpc_id');assert(++usage.calls<=maxCalls,'blob_rpc_budget');
  if(message.op==='readBlob'){
   assert(/^[a-f0-9]{64}$/.test(message.hash??''),'blob_rpc_hash');assert(Number.isSafeInteger(message.maxBytes)&&message.maxBytes>0&&message.maxBytes<=12*1024*1024,'blob_rpc_read_limit');
   const b=await store.getBlob(message.hash,{fresh:true});assert(Buffer.isBuffer(b)&&b.length<=Math.min(limit,message.maxBytes)&&hash(b)===message.hash,'blob_rpc_read_invalid');usage.reads++;return{body:b.toString('base64')};
  }
  if(message.op==='putBlob'){
   assert(typeof message.body==='string'&&message.body.length<=4*Math.ceil(limit/3)&&/^[A-Za-z0-9+/]*={0,2}$/.test(message.body),'blob_rpc_body');const b=Buffer.from(message.body,'base64');
   assert(b.length>0&&b.length<=limit,'blob_rpc_put_limit');usage.uploadBytes+=b.length;assert(usage.uploadBytes<=maxUploadBytes,'blob_rpc_upload_budget');
   const receipt=await store.putBlob(b);assert.equal(receipt.hash,hash(b),'blob_rpc_receipt');assert.equal(receipt.bytes,b.length,'blob_rpc_receipt');usage.puts++;return receipt;
  }
  throw Error('blob_rpc_operation_refused');
 }
 return{handle,usage};
}
export function createBlobClient(channel=process){
 assert(typeof channel.send==='function','blob_rpc_channel');let sequence=0;const pending=new Map();
 const receive=m=>{if(m?.type!=='blob_response')return;const p=pending.get(m.id);if(!p)return;pending.delete(m.id);m.error?p.reject(Error(m.error)):p.resolve(m.value);};
 const disconnect=()=>{for(const p of pending.values())p.reject(Error('blob_rpc_disconnected'));pending.clear();};channel.on('message',receive);channel.on('disconnect',disconnect);
 const request=(op,values)=>new Promise((resolve,reject)=>{if(pending.size>=4)return reject(Error('blob_rpc_inflight_limit'));const id=++sequence;pending.set(id,{resolve,reject});channel.send({type:'blob_request',id,op,...values},error=>{if(error){pending.delete(id);reject(Error('blob_rpc_send_failed'));}});});
 return{async readBlob(h,maxBytes){const value=await request('readBlob',{hash:h,maxBytes});return Buffer.from(value.body,'base64');},putBlob:b=>request('putBlob',{body:b.toString('base64')}),close(){channel.off('message',receive);channel.off('disconnect',disconnect);disconnect();}};
}
