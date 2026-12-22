// These fields are measured durations in the accepted recognition schema.
// All values, matches, boxes, confidence scores, completion and evidence remain.
const durations=new Set(['elapsedSeconds','elapsedMs','coldSeconds','startedAt','finishedAt','generatedAt','seconds','parseSeconds','evaluationSeconds']);
export function comparableRecognition(v){if(Array.isArray(v))return v.map(comparableRecognition);if(v&&typeof v==='object')return Object.fromEntries(Object.keys(v).filter(k=>!durations.has(k)).sort().map(k=>[k,comparableRecognition(v[k])]));return v;}
