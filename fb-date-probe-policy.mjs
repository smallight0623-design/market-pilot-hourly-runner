import assert from 'node:assert/strict';import {createHash} from 'node:crypto';
export const dateProbeOperation='fb-known-positive-dates-20261223-v1';
export const sourceJobId='fb-51272711036';
const targets=[['333317278726195','1534872895237288'],['1281285633578012','1777403047299599']];
const hash=x=>createHash('sha256').update(JSON.stringify(x)).digest('hex');
function owner(state,runId,now){assert.equal(state.lease?.runId,runId,'fb_probe_lease_required');assert(state.lease.expiresAt>now,'fb_probe_lease_expired');assert(now>=Date.parse('2026-12-23T08:00:00Z')&&now<Date.parse('2026-12-24T00:00:00Z'),'fb_probe_date_scope');}
export function makeDateProbePlan(sourceJob){
 assert.equal(sourceJob.id,sourceJobId);assert.equal(sourceJob.window?.startAt,'2026-12-23T06:00:00.000Z');assert.equal(sourceJob.window?.endAt,'2026-12-23T07:00:00.000Z');
 const inputs=targets.map(([group,id])=>{const row=sourceJob.input.find(x=>x.url==='https://www.facebook.com/groups/'+group+'/');assert(row&&row.start_date==='2026-12-23T05:59:00.000Z'&&row.end_date==='2026-12-23T07:01:00.000Z');assert(Array.isArray(row.posts_to_not_include)&&row.posts_to_not_include.length<=200&&!row.posts_to_not_include.includes(id));return {...structuredClone(row),num_of_posts:3};});
 const cases=[{name:'iso',input:structuredClone(inputs)},{name:'calendar',input:inputs.map(x=>({...structuredClone(x),start_date:'12-23-2026',end_date:'12-24-2026'}))},{name:'blank',input:inputs.map(x=>({...structuredClone(x),start_date:'',end_date:''}))}];
 const value={version:1,operation:dateProbeOperation,sourceJobId,totalMaximum:18,limitPerInput:3,targetPostIds:targets.map(x=>x[1]),cases};return {...value,hash:hash(value)};
}
export function beginDateProbe(state,plan,{runId,now,capacity}={}){
 owner(state,runId,now);assert.deepEqual(plan,makeDateProbePlan(state.jobs[sourceJobId]),'fb_probe_source_plan_changed');assert.equal(plan.totalMaximum,18);assert.equal(capacity(state).remaining>=18,true,'fb_probe_allowance_insufficient');
 state.fbDateProbeOperations??={};assert(!state.fbDateProbeOperations[dateProbeOperation],'fb_probe_operation_already_started');
 state.fbDateProbeOperations[dateProbeOperation]={version:1,plan:structuredClone(plan),startedBy:runId,startedAt:new Date(now).toISOString(),jobs:{},status:'admitted'};
}
export function reserveDateProbeCase(state,name,{runId,now,capacity}={}){
 owner(state,runId,now);const op=state.fbDateProbeOperations?.[dateProbeOperation];assert(op&&op.startedBy===runId,'fb_probe_operation_owner');assert(!op.jobs[name],'fb_probe_case_already_reserved');
 const item=op.plan.cases.find(x=>x.name===name);assert(item);assert.deepEqual(op.plan,makeDateProbePlan(state.jobs[sourceJobId]));assert(capacity(state).remaining>=6,'fb_probe_allowance_insufficient');
 assert(!Object.values(op.jobs).some(id=>['starting','unknown'].includes(state.jobs[id]?.status)),'fb_probe_ambiguous_trigger_hold');
 const id=runId+'-'+name;assert(!state.jobs[id]);const month=new Date(now+8*3600000).toISOString().slice(0,7),day=new Date(now+8*3600000).toISOString().slice(0,10);
 state.months[month]=(state.months[month]??0)+6;
 const job={id,executionRunId:runId,purpose:'known_positive_date_diagnostic_no_import',operation:dateProbeOperation,case:name,status:'starting',month,reservedDay:day,total:6,limitPerInput:3,input:structuredClone(item.input),window:structuredClone(state.jobs[sourceJobId].window),startedAt:new Date(now).toISOString()};
 state.jobs[id]=job;op.jobs[name]=id;return structuredClone(job);
}
export function settleDateProbeCase(state,id,{runId,now,snapshotId,rows,responseHash}={}){
 owner(state,runId,now);const job=state.jobs[id];assert.equal(job?.operation,dateProbeOperation);assert.equal(job.snapshotId,snapshotId);assert.equal(job.status,'pending');assert(Array.isArray(rows)&&rows.length<=job.total);assert(/^[a-f0-9]{64}$/.test(responseHash));
 job.status=rows.some(r=>r.error||r.error_code)?'completed_partial':'completed';job.completedObservedAt=new Date(now).toISOString();job.summary={received:rows.length,added:0,candidates:0,diagnosticOnly:true,noImport:true};
 job.collectionSettlement={version:1,snapshotId,returnedRows:rows.length,reservedRows:job.total,settledAt:new Date(now).toISOString(),evidence:'diagnostic_snapshot_no_import',responseHash};job.diagnosticResponseHash=responseHash;
}
