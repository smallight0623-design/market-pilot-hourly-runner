import assert from 'node:assert/strict';
export function assertQualifiedRecognitionBank(config,manifest,{required=false,rollback=false}={}){
 if(!required||rollback)return;
 const active=config?.version?.documents?.library?.catalog?.featureBank,expected=manifest?.baseBankIdentity;
 assert(expected&&active,'qualified_recognition_bank_missing');
 for(const key of ['version','metadataHash','npzHash','fingerprint'])assert.equal(active[key],expected[key],'qualified_recognition_bank_changed');
}
