import hashlib,json,pathlib,zipfile
plan=json.load(open('pipeline-plan.json'))
with zipfile.ZipFile('baseline.zip') as a,zipfile.ZipFile('hourly-package.zip') as b:
 changes=sorted(n for n in set(a.namelist())|set(b.namelist()) if (a.read(n) if n in a.namelist() else None)!=(b.read(n) if n in b.namelist() else None))
 assert changes==sorted(plan['allowedChanges'])==['cloud-state/r2-transport.mjs', 'discord-card.mjs', 'hourly/card-latency.test.mjs', 'hourly/card-read-views.test.mjs', 'hourly/card-renderer.mjs', 'hourly/delivery-recovery.mjs', 'hourly/discord.mjs', 'hourly/live.mjs', 'hourly/main.mjs', 'hourly/remote-detail-pool.mjs', 'hourly/remote-detail-pool.test.mjs', 'hourly/remote-list-pool.mjs', 'hourly/remote-list-pool.test.mjs', 'hourly/remote-publication-journal.mjs', 'hourly/remote-publication-pool.mjs', 'hourly/remote-publication-pool.test.mjs', 'hourly/remote-publication-worker.mjs', 'hourly/runner.mjs', 'recognition-release-manifest.json', 'scrapling/live-reader.mjs']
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
