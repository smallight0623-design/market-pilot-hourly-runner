import hashlib,json,pathlib,zipfile
plan=json.load(open('remote-execution-plan.json'))
with zipfile.ZipFile('baseline.zip') as a,zipfile.ZipFile('hourly-package.zip') as b:
 changes=sorted(n for n in set(a.namelist())|set(b.namelist()) if (a.read(n) if n in a.namelist() else None)!=(b.read(n) if n in b.namelist() else None))
 assert changes==sorted(plan['allowedChanges'])==['hourly/recognition-checkpoint.mjs', 'hourly/recognition-checkpoint.test.mjs', 'hourly/remote-execution-policy.json', 'hourly/remote-recognition-contract.mjs', 'hourly/remote-recognition-contract.test.mjs', 'hourly/remote-recognition-coordinator.mjs', 'hourly/remote-recognition-coordinator.test.mjs', 'hourly/remote-recognition-worker.mjs', 'hourly/remote-recognition-worker.test.mjs', 'recognition-release-manifest.json', 'recognition/adopted.py', 'recognition/probe_anchored_acceptance.py', 'recognition/probe_shop_acceptance.py', 'recognition/skin-core/hybrid.py']
 for z,out in [(a,'baseline'),(b,'app')]:
  assert len(z.namelist())==len(set(z.namelist()))
  assert sum(i.file_size for i in z.infolist())<=192*1024*1024
  for i in z.infolist():
   n=pathlib.PurePosixPath(i.filename)
   assert not n.is_absolute() and '..' not in n.parts and ':' not in i.filename and chr(92) not in i.filename
   assert n.name!='.env' and 'node_modules' not in n.parts and (i.external_attr>>16)&0o170000!=0o120000
  manifest=json.loads(z.read('recognition-release-manifest.json'))
  for n,h in manifest['files'].items():assert hashlib.sha256(z.read(n)).hexdigest()==h,n
  z.extractall(out)
print(json.dumps(dict(status='segment_reuse_only_verified',changes=changes,productionWrites=0)))
