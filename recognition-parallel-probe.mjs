import fs from 'node:fs/promises';import assert from 'node:assert/strict';import os from 'node:os';import {createHash} from 'node:crypto';
import {runAdoptedRecognition} from './app/recognition/runtime.mjs';
import {trackOwnedMemory} from './probe-owned-memory.mjs';import {comparableRecognition as stable} from './recognition-result-comparison.mjs';
const mode=process.argv[2];assert(['serial','left','right'].includes(mode));
for(const k of ['R2_ACCESS_KEY_ID','R2_SECRET_ACCESS_KEY','OPENAI_API_KEY','SCRAPPEY_API_KEY','DISCORD_TOKEN'])assert(!process.env[k],'probe_credentials_present');
const bank={version:1,metadataHash:'a751255afc927a19a7c1e4532636b7e86ce70be78517678677a0c00aee7b2c12',npzHash:'394ddd9cd59eeeaec4844f195c9a50096d90944b91c3fdf699e50c2176ea9eba',fingerprint:'8e5581fd109f9f25d894c478b4bc48d70cda4a28555092699b4520e293223bca'};
const fixtures=['ocean-heart-20261221.webp','2421041916-liliana.webp','2421042376-lando.webp','2421054057-overlay.webp'];
let executionPatch=null;try{executionPatch=JSON.parse(await fs.readFile('probe-private/auxiliary-patch.json'));}catch(e){if(e.code!=='ENOENT')throw e;}const rows=[],startedAt=new Date().toISOString(),start=performance.now(),memory=trackOwnedMemory({limitBytes:Math.min(8*1024**3,Math.floor(os.totalmem()/2)),rssLimitBytes:Math.min(8*1024**3,Math.floor(os.totalmem()/2))});let status='completed',failure=null;
try{
const selected=fixtures.map((name,index)=>({name,index})).filter(({index})=>mode==='serial'||index%2===(mode==='left'?0:1));let cursor=0,failed=null;
async function worker(){while(!failed){const next=cursor++;if(next>=selected.length)return;const{name,index}=selected[next];try{
 const bytes=await fs.readFile('app/recognition/fixtures/'+name),at=performance.now(),raw=await runAdoptedRecognition([{bytes}],{productId:'offline-'+index,python:process.env.RECOGNITION_PYTHON,maxSeconds:900,readProfileStatistics:true,skinBank:bank});
 assert(raw.complete&&!raw.timedOut&&raw.networkCalls===0&&raw.images.length===1,'recognition_incomplete');assert(raw.images[0].skins?.fixedReview?.coverageComplete!==false,'fixed_review_incomplete');
 rows.push({fixture:name,sha256:createHash('sha256').update(bytes).digest('hex'),elapsedMs:performance.now()-at,result:stable(raw)});memory.assertHealthy();
 }catch(e){failed=e;throw e;}}}
const outcomes=await Promise.allSettled([worker(),worker()]);for(const o of outcomes)if(o.status==='rejected')throw o.reason;rows.sort((a,b)=>fixtures.indexOf(a.fixture)-fixtures.indexOf(b.fixture));
}catch(e){status='failed';failure=/^[a-z0-9_]+$/.test(e.message)?e.message:'probe_failed';process.exitCode=1;}
finally{const usage=await memory.stop();if(usage.exceeded||usage.error){status='failed';failure=usage.exceeded?'probe_memory_limit':'probe_memory_sampling_failed';process.exitCode=1;}const report={mode,workersPerMachine:2,executionPolicy:executionPatch?.policy??'accepted-unchanged',executionPatch,status,failure,runId:process.env.GITHUB_RUN_ID,jobStartedAt:process.env.PROBE_JOB_STARTED_AT,startedAt,finishedAt:new Date().toISOString(),elapsedMs:performance.now()-start,hardware:{logicalCpus:os.cpus().length,cpuModel:os.cpus()[0]?.model,totalMemoryBytes:os.totalmem()},memory:usage,bank,rows,sourceCalls:0,paidRequests:0,aiCalls:0,discordCalls:0,productionWrites:0};await fs.mkdir('probe-private',{recursive:true});await fs.writeFile('probe-private/recognition-'+mode+'.json',JSON.stringify(report));console.log(JSON.stringify({mode,status,failure,completed:rows.length,elapsedMs:report.elapsedMs,memory:usage,hardware:report.hardware,productionWrites:0}));}
