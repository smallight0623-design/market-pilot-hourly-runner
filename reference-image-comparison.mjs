import assert from 'node:assert/strict';import{assertEquivalentRecognition}from'./recognition-result-comparison.mjs';
// One-image baseline reports assembled in task order; no recognition fields removed.
export function compareReferenceImages(result,fixtures,hashes,reference){
 assert(Array.isArray(fixtures)&&fixtures.length>0&&fixtures.length<=20);assert.equal(hashes.length,fixtures.length);assert.equal(result.images.length,fixtures.length);
 const expected=structuredClone(reference.rows[0].result);expected.images=fixtures.map((fixture,n)=>{const row=reference.rows.find(r=>r.fixture===fixture);assert(row,'unknown_reference_fixture');assert.equal(row.sha256,hashes[n],'reference_source_hash');const image=structuredClone(row.result.images[0]);image.imageIndex=n+1;assert.equal(result.images[n].imageIndex,n+1);assert.equal(result.images[n].sourceSha256,row.sha256,'ordered_image_source');return image;});
 return assertEquivalentRecognition(result,expected);
}
