"""Pure evidence extraction for the free-reader trial; never infers a sale."""
import calendar,hashlib,json,re
from datetime import datetime,timedelta,timezone
from urllib.parse import urlparse,parse_qs

def identity(node,expected):
 values=[]
 for a in node.css('a[href]'):
  u=urlparse(a.attrib.get('href',''))
  if u.scheme!='im' or not re.fullmatch(r'[0-9]{1,20}',u.netloc):continue
  q=parse_qs(u.query)
  if any(len(v)!=1 for v in q.values()):continue
  q={k:v[0]for k,v in q.items()}
  if q.get('i')!=str(expected):continue
  values.append(dict(id=str(expected),sellerId=u.netloc,serverLabel=q.get('sn'),title=q.get('t'),price=q.get('price')))
 keys={(x['sellerId'],x['serverLabel'])for x in values}
 return values[0]if len(keys)==1 else None

def interval(raw,observed):
 now=datetime.fromisoformat(observed)
 month=re.fullmatch(r'(\d+)個月前',raw)
 if month:
  age=int(month[1])
  if not 0<=age<=1200:return None
  def shift(n):
   year,index=divmod(now.year*12+now.month-1-n,12)
   return now.replace(year=year,month=index+1,day=min(now.day,calendar.monthrange(year,index+1)[1]))
  return dict(start=shift(age+1).isoformat(),end=shift(age).isoformat())
 m=re.fullmatch(r'(\d+)\s*(秒|分鐘|小時|天|週)前',raw)
 if raw=='剛剛':return dict(start=(now-timedelta(minutes=1)).isoformat(),end=observed)
 if not m:return None
 unit={'秒':1,'分鐘':60,'小時':3600,'天':86400,'週':604800}[m[2]];age=int(m[1])*unit
 return dict(start=(now-timedelta(seconds=age+unit)).isoformat(),end=(now-timedelta(seconds=age)).isoformat())

def hydrated_rows(response):
 raw=response.css('script#__NUXT_DATA__::text').get()
 if not isinstance(raw,str)or len(raw)>2*1024*1024:return {}
 try:flat=json.loads(raw)
 except (ValueError,TypeError):return {}
 if not isinstance(flat,list)or len(flat)>100000:return {}
 def value(i,depth=0):
  if type(i)is not int or not 0<=i<len(flat)or depth>6:return None
  x=flat[i]
  if isinstance(x,list)and x and x[0]in ['Reactive','ShallowReactive']:return value(x[1],depth+1)
  if isinstance(x,dict):return{k:value(v,depth+1)for k,v in x.items()}
  if isinstance(x,list):return[value(v,depth+1)for v in x[:100]]
  return x
 result={}
 for i,x in enumerate(flat):
  if not isinstance(x,dict)or not all(k in x for k in ['id','ware_title','sell_user','game_info']):continue
  row=value(i);key=str(row.get('id',''))
  if not re.fullmatch(r'[0-9]{1,20}',key)or row.get('game_id')!=21738 or str(row.get('ware_type'))!='2':continue
  if key in result and result[key]!=row:result[key]=None
  elif key not in result:result[key]=row
 return result

def listing_rows(response,observed):
 rows=[];hydrated=hydrated_rows(response)
 for node in response.css('.list-item'):
  ids=set()
  for a in node.css('a[href]'):
   m=re.fullmatch(r'(?:https://www\.8591\.com\.tw)?/v3/mall/detail/(\d+)(?:\?[^#]*)?',a.attrib.get('href',''))
   if m:ids.add(m[1])
  if len(ids)!=1:continue
  key=next(iter(ids));im=identity(node,key);text=node.get_all_text(separator=' ',strip=True);labels=set(re.findall(r'((?:\d+\s*(?:秒|分鐘|小時|天|週|個月)前)|剛剛)\s*刊登',text));label=next(iter(labels))if len(labels)==1 else None
  title=node.css('a.show-title::text').get()or(im or{}).get('title')
  embedded=hydrated.get(key);identity_kind='source_im_link'if im else None
  if embedded and re.sub(r'\s+','',embedded.get('ware_title',''))==re.sub(r'\s+','',title or''):
   server=(embedded.get('game_info')or{}).get('server')or{};seller=str(embedded.get('sell_user',''))
   if re.fullmatch(r'[0-9]{1,20}',seller)and isinstance(server.get('name'),str):
    if im and (im['sellerId']!=seller or im['serverLabel']!=server['name']):im=None;identity_kind='conflict'
    elif not im:im=dict(sellerId=seller,serverLabel=server['name'],price=embedded.get('ware_price'));identity_kind='source_hydration_id_title_bound'
  price=(im or{}).get('price');price=int(str(price).replace(',',''))if isinstance(price,(str,int))and not isinstance(price,bool)and re.fullmatch(r'[\d,]+',str(price))else None
  rows.append(dict(id=key,sourceUrl='https://www.8591.com.tw/v3/mall/detail/'+key,title=title,askingPrice=price,sellerId=(im or{}).get('sellerId'),serverLabel=(im or{}).get('serverLabel'),publicationRaw=label,publicationInterval=interval(label,observed)if label else None,observedAt=observed,identityEvidence=identity_kind))
 return rows

def pagination(response):
 def integer(s):
  x=response.css(s).get();return int(x)if isinstance(x,str)and re.fullmatch(r'\s*\d+\s*',x)else None
 text=' '.join(response.css('.page-limit *::text').getall());total=re.search(r'共\s*(\d+)\s*頁',text)
 return dict(currentPage=integer('.pageCurrentfang::text'),reportedTotal=integer('.pageLast .red::text'),totalPages=int(total[1])if total else None)
