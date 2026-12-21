import assert from 'node:assert/strict';
import {assertQualifiedRecognitionBank} from './recognition-bank-policy.mjs';

// A gift-list-only deployment preserves the active account recognition bank.
// It does not promote a recognition bank or restore the manifest's old scopes.
export function assertGiftListRecognitionPreserved(config,manifest,plan,delta,{rollback=false}={}) {
 if(rollback||!plan.preserveActiveRecognitionBank) {
  return assertQualifiedRecognitionBank(config,manifest,{required:plan.requireRecognitionBankIdentity===true,rollback});
 }
 const allowed=['gifts/cloud.mjs','gifts/cloud.test.mjs','gifts/listing.mjs','gifts/listing.test.mjs','gifts/live.mjs','gifts/main.mjs','recognition-release-manifest.json'].sort();
 assert.deepEqual([...plan.allowedChanges].sort(),allowed,'gift_only_plan_required');
 assert.equal(delta?.baseline,plan.before,'gift_delta_baseline_changed');
 assert.equal(delta?.candidate,plan.after,'gift_delta_candidate_changed');
 assert.deepEqual(delta?.changedFiles,allowed,'gift_delta_scope_changed');
 assert.equal(delta?.unchangedRecognition,true,'gift_recognition_code_changed');
 assert.equal(delta?.unchangedAccounts,true,'gift_account_code_changed');
 const active=config?.version?.documents?.library?.catalog?.featureBank;
 assert.deepEqual(active,plan.preserveActiveRecognitionBank,'active_recognition_bank_changed');
 assert.deepEqual(manifest?.baseBankIdentity,plan.candidateManifestBank,'gift_manifest_bank_changed');
 assert([plan.before,plan.after].includes(config.version.releaseHash),'gift_release_baseline_changed');
}
