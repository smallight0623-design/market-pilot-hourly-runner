import assert from 'node:assert/strict';
export const operation='fb-known-positive-direct-posts-20261223-v1',dataset='gd_lyclm1571iy3mv57zw';
export const urls=['https://www.facebook.com/groups/333317278726195/posts/1534872895237288/','https://www.facebook.com/groups/1281285633578012/posts/1777403047299599/'];
export function reserveDirectPostDiagnostic(state,{runId,now,capacity}={}){
 assert.equal(state.lease?.runId,runId);assert(state.lease.expiresAt>now);assert(now>=Date.parse('2026-12-23T08:00:00Z')&&now<Date.parse('2026-12-24T00:00:00Z'));
 assert(capacity(state).remaining>=2,'fb_direct_allowance_insufficient');assert(!Object.values(state.jobs).some(j=>j.operation===operation),'fb_direct_operation_already_started');
 const month=new Date(now+28800000).toISOString().slice(0,7);state.months[month]=(state.months[month]??0)+2;
 const job={id:runId+'-direct',executionRunId:runId,operation,purpose:'known_positive_direct_url_no_import',providerDataset:dataset,status:'starting',month,total:2,limitPerInput:1,input:urls.map(url=>({url})),startedAt:new Date(now).toISOString()};state.jobs[job.id]=job;return structuredClone(job);
}
