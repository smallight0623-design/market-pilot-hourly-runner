"""Bounded soak: isolated evidence only, no production or paid credentials."""
import argparse,hashlib,json,re,time
from datetime import datetime,timezone
from pathlib import Path
from urllib.parse import urlencode
from scrapling_probe import BANDS,inspect_page,inspect_completed
from scrapling_evidence import listing_rows,pagination

def main():
 p=argparse.ArgumentParser();p.add_argument('--http1',action='store_true');p.add_argument('--output',required=True);p.add_argument('--rounds',type=int,default=3);p.add_argument('--interval',type=int,default=900);a=p.parse_args()
 if not 1<=a.rounds<=4 or a.interval<600:raise ValueError('soak_limits')
 from scrapling.fetchers import Fetcher
 root=Path(a.output);root.mkdir(exist_ok=False);report=dict(version=1,startedAt=datetime.now(timezone.utc).isoformat(),paidRequests=0,productionWrites=0,discordCalls=0,transport='http1.1'if a.http1 else'default',rounds=[])
 for number in range(a.rounds):
  start=time.monotonic();rows=[];detail_ids=[];completed=[];observations=[]
  def read(url,kind,name):
   last=None
   for attempt in range(2):
    t=time.monotonic();at=datetime.now(timezone.utc).isoformat();ob=dict(url=url,kind=kind,observedAt=at,attempt=attempt+1)
    try:
     response=Fetcher.get(url,timeout=25,retries=1,follow_redirects=False,**({'http_version':2}if a.http1 else{}));body=response.body
     if len(body)>8*1024*1024:raise ValueError('size_limit')
     ob.update(status=response.status,bytes=len(body),sha256=hashlib.sha256(body).hexdigest());(root/(f'r{number}-{name}-a{attempt}.private.html')).write_bytes(body)
     if response.status==200:
      view=inspect_page(response,kind);ob.update(blocked=view['blocked'],pagination=pagination(response));ob['rows']=listing_rows(response,at)if kind=='list'else inspect_completed(response)if kind=='completed'else []
      if kind=='detail':ob.update(view)
      if not ob['blocked'] and (kind=='detail' or ob['rows']):last=ob;observations.append(ob);time.sleep(2);return ob
     if response.status in [401,403,429]or ob.get('blocked'):ob['stopRetry']=True
    except Exception as error:
     ob.update(error=type(error).__name__)
     code=getattr(error,'code',None);status=getattr(getattr(error,'response',None),'status_code',None)
     if isinstance(code,int):ob['transportCode']=int(code)
     if isinstance(status,int):ob['exceptionHttpStatus']=status
     if status in [401,403,429]:ob['stopRetry']=True
    ob['seconds']=round(time.monotonic()-t,3);observations.append(ob);last=ob
    if ob.get('stopRetry'):break
    if attempt==0:time.sleep(3)
   time.sleep(2);return last
  for band,(low,high)in enumerate(BANDS):
   for offset in [0,10,20]:
    url='https://www.8591.com.tw/v3/mall/list/21738?'+urlencode(dict(ware_type=2,price_start=low,price_end=high,time_sort=1,offset=offset));r=read(url,'list',f'b{band}-o{offset}');rows.extend(r.get('rows',[]))
    if offset==0 and r.get('rows'):detail_ids.append(r['rows'][0]['id'])
  for offset in range(0,200,10):
   url='https://www.8591.com.tw/v3/mall/list/21738?'+urlencode(dict(ware_type=2,buy_status=1,time_sort=1,offset=offset));r=read(url,'completed',f'c{offset}');completed.extend(r.get('rows',[]))
  for key in dict.fromkeys(detail_ids):read('https://www.8591.com.tw/v3/mall/detail/'+key,'detail','d'+key)
  record=dict(number=number,observedAt=datetime.now(timezone.utc).isoformat(),elapsedSeconds=round(time.monotonic()-start,2),listings=rows,completed=completed,observations=observations);report['rounds'].append(record);(root/'soak.private.json').write_text(json.dumps(report,ensure_ascii=False),encoding='utf8');print(json.dumps(dict(event='soak_round_saved',round=number,listings=len(rows),completed=len(completed),requests=len(observations),errors=sum(bool(x.get('error'))for x in observations),paidRequests=0,productionWrites=0)),flush=True)
  if number+1<a.rounds:time.sleep(max(0,a.interval-(time.monotonic()-start)))
if __name__=='__main__':main()

