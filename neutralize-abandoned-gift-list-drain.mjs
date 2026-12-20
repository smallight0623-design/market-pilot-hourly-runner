import assert from'node:assert/strict';import{S3Client,PutObjectCommand,GetObjectCommand}from'@aws-sdk/client-s3';
const e=process.env;assert.equal(e.PAID_8591_ENABLED,'false');
const client=new S3Client({endpoint:e.R2_ENDPOINT,region:'auto',forcePathStyle:true,maxAttempts:1,credentials:{accessKeyId:e.R2_ACCESS_KEY_ID,secretAccessKey:e.R2_SECRET_ACCESS_KEY}}),object={Bucket:'market-pilot-state-trial',Key:'i015-trial/hourly-live-v1/diagnostics/gift-list-20261221/drain-before.json'};
try{
 // The abandoned pause MUST create this exact backup with IfNoneMatch first.
 // Atomically occupying only an absent backup makes its later pause fail before
 // touching controls. A real existing backup is never replaced or deleted.
 const marker=Buffer.from(JSON.stringify({version:1,cancelled:true,cancelledRunId:'50666626809',reason:'abandoned_before_runner_start',at:new Date().toISOString()}));
 try{await client.send(new PutObjectCommand({...object,Body:marker,IfNoneMatch:'*',ContentType:'application/json'}));}catch(x){if(x.$metadata?.httpStatusCode!==412)throw Error('cancellation_marker_write_unknown');}
 const response=await client.send(new GetObjectCommand(object));assert(response.ContentLength<=16384);const saved=JSON.parse(Buffer.from(await response.Body.transformToByteArray()));
 assert.equal(saved.cancelled,true,'abandoned_drain_already_reserved');assert.equal(saved.cancelledRunId,'50666626809');
 console.log(JSON.stringify({status:'abandoned_drain_durably_blocked',runId:saved.cancelledRunId,controlWrites:0,businessStateWrites:0,conditionalWriteVerified:true}));
}finally{client.destroy();}
