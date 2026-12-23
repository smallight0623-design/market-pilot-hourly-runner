import zipfile,pathlib,json,hashlib
with zipfile.ZipFile('hourly-package.zip') as z:
 assert len(z.namelist())==len(set(z.namelist()))
 assert sum(i.file_size for i in z.infolist())<=192*1024*1024
 for i in z.infolist():
  p=pathlib.PurePosixPath(i.filename)
  assert not p.is_absolute() and '..' not in p.parts and ':' not in i.filename and chr(92) not in i.filename and (i.external_attr>>16)&0o170000!=0o120000
 for n,h in json.loads(z.read('recognition-release-manifest.json'))['files'].items():assert hashlib.sha256(z.read(n)).hexdigest()==h
 z.extractall('app')
