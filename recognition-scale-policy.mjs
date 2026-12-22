import assert from'node:assert/strict';
export const scaleStages=[2,5,10,20];
export const scaleFixtures=['ocean-heart-20261221.webp','2421041916-liliana.webp','2421042376-lando.webp','2421054057-overlay.webp'];
export function scalePlan(machines){
 assert(scaleStages.includes(machines),'invalid_scale_stage');
 return{version:1,machines,workersPerMachine:2,requestedTasks:machines*2,synthetic:true,uniqueFixtureImages:4,publicationCalls:0,allocation:Array.from({length:machines},(_,machine)=>({machine,tasks:[machine*2,machine*2+1].map(index=>({taskId:'scale-'+machines+'-'+index,fixture:scaleFixtures[index%4]}))})),limitations:['Capacity test repeats4fixed images; this is not40distinct new products or a live delivery test.','Account concurrency is shared with collection and other workflows; requested20does not prove20actually overlapped.']};
}
export function intervalPeak(intervals){const events=[];for(const [start,finish] of intervals){assert(Number.isFinite(start)&&Number.isFinite(finish)&&finish>=start);events.push([start,1],[finish,-1]);}let active=0,peak=0;for(const[,delta]of events.sort((a,b)=>a[0]-b[0]||a[1]-b[1])){active+=delta;peak=Math.max(peak,active);}return peak;}
export function scaleSummary(plan,reports){
 assert.equal(reports.length,plan.machines,'missing_machine_report');assert.equal(new Set(reports.map(r=>r.machine)).size,plan.machines);
 const expected=new Map(plan.allocation.flatMap(a=>a.tasks).map(t=>[t.taskId,t])),seen=new Set(),times=[],machineTimes=[];
 for(const report of reports){assert.equal(report.status,'completed');assert.equal(report.rows.length,2);assert(Number.isInteger(report.machine)&&report.machine>=0&&report.machine<plan.machines);machineTimes.push([Date.parse(report.startedAt),Date.parse(report.finishedAt)]);for(const row of report.rows){const task=expected.get(row.taskId);assert(task&&!seen.has(row.taskId));assert(plan.allocation[report.machine].tasks.some(t=>t.taskId===row.taskId));assert.equal(row.fixture,task.fixture);assert.equal(row.qualityMatched,true);seen.add(row.taskId);times.push([Date.parse(row.startedAt),Date.parse(row.finishedAt)]);}}
 assert.equal(seen.size,plan.requestedTasks);return{requestedMachines:plan.machines,actualPeakMachines:intervalPeak(machineTimes),actualPeakTasks:intervalPeak(times),completedTasks:seen.size,recognitionSpanMs:Math.max(...machineTimes.map(x=>x[1]))-Math.min(...machineTimes.map(x=>x[0])),qualityMatched:true,synthetic:true,distinctFixtureImages:4,publicationCalls:0};
}
