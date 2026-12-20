import test from'node:test';import assert from'node:assert/strict';import{createHash}from'node:crypto';import{abandonedDrainDecision}from'./abandoned-drain-policy.mjs';
const before={version:1,revision:20,paused:false,projects:{'aov-8591':false,'facebook-feed':true},updatedAt:'before'},paused=Buffer.from(JSON.stringify({...before,revision:21,projects:{...before.projects,'aov-8591':true},updatedAt:'paused'})),saved={before,pausedHash:createHash('sha256').update(paused).digest('hex')};
test('missing backup never changes controls',()=>assert.equal(abandonedDrainDecision(Buffer.from('{}'),null),'not_started'));
test('the explicit abandoned-run tombstone never changes controls',()=>assert.equal(abandonedDrainDecision(Buffer.from('{}'),{cancelled:true,cancelledRunId:'50666626809'}),'not_started'));
test('only the exact abandoned pause can be resumed',()=>assert.equal(abandonedDrainDecision(paused,saved),'resume'));
test('already restored control is left intact',()=>assert.equal(abandonedDrainDecision(Buffer.from(JSON.stringify({...before,revision:22,updatedAt:'later'})),saved),'already_restored'));
test('unrelated changes block compensation',()=>assert.throws(()=>abandonedDrainDecision(Buffer.from(JSON.stringify({...before,paused:true})),saved),/control_changed/));
