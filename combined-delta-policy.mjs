import assert from 'node:assert/strict';
export function assertCombinedDelta({before,after,qualified,allowedChanges}){
 const names=[...new Set([...Object.keys(before),...Object.keys(after)])].sort();
 const changed=names.filter(n=>before[n]!==after[n]);
 assert.deepEqual(changed,[...allowedChanges].sort(),'combined_delta_changed');
 assert(changed.length>0&&changed.length<=24,'combined_delta_size');
 for(const n of names){
  assert(/^[a-f0-9]{64}$/.test(after[n]??''),'missing_or_invalid_after_file');
  if(n.startsWith('recognition/')||n.startsWith('catalog/')||n.startsWith('hourly/'))assert.equal(after[n],qualified[n],'qualified_code_mismatch:'+n);
  else if(n!=='recognition-release-manifest.json'&&!n.startsWith('gifts/'))assert.equal(after[n],before[n],'unrelated_code_changed:'+n);
 }
 return {changedFiles:changed.length,qualifiedRecognitionPreserved:true,qualifiedCatalogPreserved:true,qualifiedHourlyPreserved:true,unrelatedCodePreserved:true};
}
