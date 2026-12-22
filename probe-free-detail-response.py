import json,hashlib,re,sys,subprocess
from pathlib import Path
from datetime import datetime,timezone
from scrapling.fetchers import Fetcher
root=Path('probe-private');root.mkdir(exist_ok=True)
ids=['2421226653','2421226741','2421226755','2421226777']
if '--batch' in sys.argv:
 jobs=[subprocess.Popen([sys.executable,__file__,id],stdout=subprocess.PIPE,stderr=subprocess.DEVNULL,text=True)for id in ids]
 rows=[]
 for p in jobs:
  out,_=p.communicate(timeout=45);assert p.returncode==0;rows.append(json.loads(out))
 report=dict(status='isolated_parallel_free_responses_saved',responses=rows,sourceRequests=len(rows),paidRequests=0,aiCalls=0,discordCalls=0,productionWrites=0)
 (root/'soak.private.json').write_text(json.dumps(report),encoding='utf8');print(json.dumps(report));sys.exit(0)
id=sys.argv[1] if len(sys.argv)>1 else'2421226777';assert id in ids
url='https://www.8591.com.tw/v3/mall/detail/'+id
r=Fetcher.get(url,timeout=25,retries=1,follow_redirects=False)
b=r.body
assert len(b)<=8*1024*1024
(root/('response-'+id+'.private.html')).write_bytes(b)
headers={str(k):str(v) for k,v in r.headers.items() if str(k).lower() in ['content-type','server','location','cache-control','date','content-length','retry-after']}
text=b.decode('utf8',errors='replace')
proof=dict(status='isolated_free_response_saved',at=datetime.now(timezone.utc).isoformat(),url=url,finalUrl=str(r.url),httpStatus=r.status,bytes=len(b),sha256=hashlib.sha256(b).hexdigest(),headers=headers,title=re.findall(r'<title[^>]*>(.*?)</title>',text,re.S),containsProductId='2421226777'in text,sourceRequests=1,paidRequests=0,aiCalls=0,discordCalls=0,productionWrites=0)
(root/'soak.private.json').write_text(json.dumps(proof),encoding='utf8')
print(json.dumps(proof))
