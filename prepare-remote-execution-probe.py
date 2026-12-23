import json,hashlib
from pathlib import Path
sha=lambda b:hashlib.sha256(b).hexdigest()
p=json.loads(Path('remote-execution-plan.json').read_text())
assert sha(Path('hourly-package.zip').read_bytes())==p['after']
manifest=json.loads(Path('app/recognition-release-manifest.json').read_text())
policy=json.loads(Path('app/hourly/remote-execution-policy.json').read_text())
for name,v in policy['changedImplementation'].items():assert sha((Path('app')/name).read_bytes())==v['after']
names=['remote-recognition-contract.mjs','remote-recognition-contract.test.mjs','remote-recognition-worker.mjs','remote-recognition-worker.test.mjs']
files={n:sha((Path('app/hourly')/n).read_bytes()) for n in names}
for n,h in files.items():assert manifest['files']['hourly/'+n]==h
Path('probe-private').mkdir(exist_ok=True)
Path('probe-private/auxiliary-patch.json').write_text(json.dumps(policy),encoding='utf-8')
Path('probe-private/remote-worker-patch.json').write_text(json.dumps({'version':1,'files':files,'executionPackage':p['after']}),encoding='utf-8')
print(json.dumps({'status':'actual_execution_zip_verified_no_source_patches','candidate':p['after']}))
