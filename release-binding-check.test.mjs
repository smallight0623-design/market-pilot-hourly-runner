import test from 'node:test';import assert from 'node:assert/strict';import {assertReleaseBinding} from './release-binding-check.mjs';const old='a'.repeat(64),next='b'.repeat(64);
test('current fully bound release is accepted',()=>assert.equal(assertReleaseBinding({approved:old,publisher:old,configuration:old}).status,'confirmed'));
test('passing candidate tests cannot authorize switching only the GitHub pin',()=>assert.throws(()=>assertReleaseBinding({approved:next,publisher:old,configuration:old}),/publisher_release_not_confirmed/));
test('configuration is independently checked even when publisher state matches',()=>assert.throws(()=>assertReleaseBinding({approved:next,publisher:next,configuration:old}),/configuration_release_not_confirmed/));
test('malformed and incomplete contracts fail closed',()=>{for(const v of [{approved:'wrong',publisher:old,configuration:old},{approved:old,configuration:old},{approved:old,publisher:old}])assert.throws(()=>assertReleaseBinding(v));});
