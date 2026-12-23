// These fields are measured durations in the accepted recognition schema.
// All values, matches, boxes, confidence scores, completion and evidence remain.
const durations=new Set(['elapsedSeconds','elapsedMs','coldSeconds','startedAt','finishedAt','generatedAt','seconds','parseSeconds','evaluationSeconds']);
export function comparableRecognition(v){if(Array.isArray(v))return v.map(comparableRecognition);if(v&&typeof v==='object')return Object.fromEntries(Object.keys(v).filter(k=>!durations.has(k)).sort().map(k=>[k,comparableRecognition(v[k])]));return v;}

// Different CPU instruction sets produce tiny OCR/rank diagnostic differences.
// Decisions, identities, boxes, skin evidence and all other numbers stay exact.
export function assertEquivalentRecognition(actual,expected){
 const stats={diagnosticFloatDifferences:0,maxDiagnosticDelta:0};
 const fail=p=>{throw new Error('recognition_difference:'+p.join('/'));};
 function walk(a,b,p=[]){
  if(Object.is(a,b))return;
  if(typeof a==='number'&&typeof b==='number'&&Number.isFinite(a)&&Number.isFinite(b)&&p[0]==='images'&&/^\d+$/.test(String(p[1]))&&p[2]==='ranks'&&['score','shapeScore','colorScore','confidence','detailSelectionScore'].includes(p.at(-1))){
   const delta=Math.abs(a-b);if(delta>1e-5)fail(p);
   stats.diagnosticFloatDifferences++;stats.maxDiagnosticDelta=Math.max(stats.maxDiagnosticDelta,delta);return;
  }
  if(!a||!b||typeof a!=='object'||typeof b!=='object'||Array.isArray(a)!==Array.isArray(b))fail(p);
  const ak=Object.keys(a).sort(),bk=Object.keys(b).sort();
  if(JSON.stringify(ak)!==JSON.stringify(bk))fail(p);
  for(const k of ak)walk(a[k],b[k],[...p,k]);
 }
 walk(comparableRecognition(actual),comparableRecognition(expected));return stats;
}
