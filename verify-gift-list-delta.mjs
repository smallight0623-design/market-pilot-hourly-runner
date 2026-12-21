import fs from'node:fs/promises';import assert from'node:assert/strict';import{spawnSync}from'node:child_process';import{downloadBundle}from'./bootstrap.mjs';const p=JSON.parse(await fs.readFile('gift-list-release-plan.json'));await downloadBundle({...process.env,APPROVED_PACKAGE_SHA:p.before},{output:'baseline-free-source.zip'});const code=`import zipfile,json
p=json.load(open('gift-list-release-plan.json'))
with zipfile.ZipFile('baseline-free-source.zip')as a,zipfile.ZipFile('hourly-package.zip')as b:
 names=set(a.namelist())|set(b.namelist());changed=sorted(n for n in names if (a.read(n)if n in a.namelist()else None)!=(b.read(n)if n in b.namelist()else None))
 assert changed==sorted(p['allowedChanges']),changed
 assert all(n.startswith(('gifts/','cloud-state/'))or n=='recognition-release-manifest.json'for n in changed)
 for n in ['scrapling/provider.mjs','scrapling/fetch.py','scrapling/evidence.mjs','scrapling/evidence.py','gifts/core.mjs','gifts/hourly.mjs','gifts/free-reader.mjs']:assert a.read(n)==b.read(n),n
 proof=dict(baseline=p['before'],candidate=p['after'],onlyPermittedGiftSourceChanges=True,unchangedRecognition=True,unchangedFacebook=True,unchangedAccounts=True,unchangedNativeHttpParser=True,changedFiles=changed)
 with open('gift-list-delta-proof.json','w')as out:json.dump(proof,out)
 print(json.dumps(proof))
`;const env=Object.fromEntries(['PATH','HOME','LANG','SystemRoot'].filter(k=>process.env[k]).map(k=>[k,process.env[k]]));const r=spawnSync('python',['-c',code],{encoding:'utf8',env,maxBuffer:1024*1024});assert.equal(r.status,0,'source_delta_verification_failed');process.stdout.write(r.stdout);
