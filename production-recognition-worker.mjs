import fs from 'node:fs/promises';
import assert from 'node:assert/strict';
import {createBlobClient} from './worker-blob-capability.mjs';
import {runRemoteRecognitionPair} from './app/hourly/remote-recognition-worker.mjs';

for(const key of ['R2_ACCESS_KEY_ID','R2_SECRET_ACCESS_KEY','SCRAPPEY_API_KEY','RELAYROUTER_API_KEY','DISCORD_ROUTING_KEY','REMOTE_RECOGNITION_TOKEN','GITHUB_TOKEN'])assert(!process.env[key]);
const plan=JSON.parse(await fs.readFile('worker-plan.json','utf8'));
const io=createBlobClient();
let sequence=0;
function beforeStart(){
  const id=++sequence;
  return new Promise(resolve=>{
    const listener=m=>{if(m?.type!=='gate_response'||m.id!==id)return;process.off('message',listener);resolve(m.current===true);};
    process.on('message',listener);process.send({type:'gate_request',id},error=>{if(error){process.off('message',listener);resolve(false);}});
  });
}
const startedAt=new Date().toISOString();
try{
  const outcomes=await runRemoteRecognitionPair(plan.assignments,{executionRelease:plan.release,executionPolicy:plan.executionPolicy,recognitionEndsAt:plan.recognitionEndsAt,cpuReviewAssets:plan.cpuReviewAssets??null,readBlob:io.readBlob,putBlob:io.putBlob,python:process.env.RECOGNITION_PYTHON,beforeStart});
  const results=outcomes.filter(o=>o.status==='fulfilled').map(o=>o.value);
  await fs.writeFile('worker-results.json',JSON.stringify({startedAt,finishedAt:new Date().toISOString(),results}));
}finally{io.close();process.disconnect();}
