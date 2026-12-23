import json,hashlib
from pathlib import Path
manifest=json.loads(Path('remote-worker-probe-sources.json').read_text(encoding='utf-8'))
expected={'remote-recognition-contract.mjs','remote-recognition-contract.test.mjs','remote-recognition-worker.mjs','remote-recognition-worker.test.mjs'}
assert manifest['version']==1 and set(manifest['files'])==expected
for name,h in manifest['files'].items():
 raw=(Path('probe-worker-sources')/name).read_bytes();assert hashlib.sha256(raw).hexdigest()==h
 target=Path('app/hourly')/name;assert not target.exists(),name;target.write_bytes(raw)
Path('probe-private/remote-worker-patch.json').write_text(json.dumps(manifest,sort_keys=True),encoding='utf-8')
print(json.dumps({'status':'isolated_worker_contract_installed','files':len(expected),'productionWrites':0}))
