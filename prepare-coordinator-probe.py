import hashlib,json
from pathlib import Path
m=json.loads(Path('coordinator-probe-sources.json').read_text(encoding='utf-8'));assert m['version']==1 and set(m['files'])=={'remote-recognition-coordinator.mjs','remote-recognition-coordinator.test.mjs'}
for name,h in m['files'].items():
 b=(Path('probe-coordinator-sources')/name).read_bytes();assert hashlib.sha256(b).hexdigest()==h
 p=Path('app/hourly')/name;assert not p.exists();p.write_bytes(b)
Path('probe-private/coordinator-patch.json').write_text(json.dumps(m,sort_keys=True),encoding='utf-8')
