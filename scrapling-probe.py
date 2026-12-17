"""Read-only 8591 experiment. No production state, Discord or paid providers."""
import argparse, hashlib, json, re, time
from datetime import datetime, timezone
from pathlib import Path
from urllib.parse import urlencode, urlparse, parse_qs

BANDS = [(100, 500), (500, 1000), (1000, 3000), (3000, 5000), (5000, 10000), (10000, 600000)]

def inspect_page(response, kind, product_id=None):
    # Recommendations must never masquerade as catalogue results.
    ids = [];items = []
    for anchor in response.css('.list-item a[href]'):
        href = anchor.attrib.get('href', '')
        match = re.fullmatch(r'(?:https://www\.8591\.com\.tw)?/v3/mall/detail/(\d+)(?:\?[^#]*)?', href)
        if match and match[1] not in ids:
            ids.append(match[1])
    for item in response.css('.list-item'):
        raw=item.get_all_text(separator=' ',strip=True)
        publication=re.findall(r'(?:[0-9]+\s*(?:秒|分鐘|小時|天|週|周|個月)前|剛剛)\s*刊登',raw)
        if publication:items.append(dict(publicationText=publication))
    text = response.get_all_text(separator=' ', strip=True)
    title = response.css('title::text').get()
    images = []
    for node in response.css('.carousel-item img, .mall-detailed-introduce .editor-detail img, .product-cover img'):
        url = node.attrib.get('src') or node.attrib.get('data-src', '')
        if urlparse(url).hostname == 'uploadcdn.8591.com.tw' and urlparse(url).scheme == 'https' and url not in images:
            images.append(url)
    blocked = bool(re.search(r'Just a moment|Access denied|人機驗證|確認您是真人', text, re.I))
    return dict(title=title, ids=ids, publicationEvidence=items, imageCount=len(images), images=images,
                blocked=blocked, productIdentityVerified=bool(product_id and response.css(f'a[href*="i={product_id}"]')),
                # Disappearance and failure are never interpreted as a sale.
                saleStatus='unverified', priceTexts=response.css('.price::text, .price-num::text').getall(),
                pageHasProductRows=bool(response.css('.list-item')))

def inspect_completed(response):
    rows=[]
    for item in response.css('.list-item'):
        labels=[n.get_all_text(strip=True) for n in item.css('.is-complete')]
        if labels!=['交易完成']:continue
        identities=[]
        for link in item.css('a[href]'):
            u=urlparse(link.attrib.get('href',''))
            if u.scheme!='im' or not re.fullmatch(r'[0-9]{1,20}',u.netloc):continue
            q=parse_qs(u.query)
            if any(len(v)!=1 for v in q.values()):continue
            q={k:v[0]for k,v in q.items()}
            if not re.fullmatch(r'[0-9]{1,20}',q.get('i','')) or q.get('tn')!='帳號' or q.get('gn')!='Garena 傳說對決':continue
            identities.append(dict(completedRecordId=q['i'],sellerId=u.netloc,server=q.get('sn'),title=q.get('t'),displayPrice=q.get('price')))
        if len(identities)!=1:continue
        rows.append(dict(**identities[0],status='platform_completed',statusText='交易完成',priceType='platform_completed_display_price',
                         originalProductId=None,identityMatchStatus='unmatched',sourceText=item.get_all_text(separator=' ',strip=True)))
    return rows

def main():
    p = argparse.ArgumentParser();p.add_argument('--output', required=True);p.add_argument('--rounds', type=int, default=1);p.add_argument('--pages',type=int,default=2);p.add_argument('--delay',type=float,default=3);a=p.parse_args()
    if not 1<=a.rounds<=3 or not 1<=a.pages<=2 or a.delay<2:raise ValueError('probe_limits')
    from scrapling.fetchers import Fetcher
    root=Path(a.output);root.mkdir(parents=True,exist_ok=False)
    report=dict(version=1,paidRequests=0,productionWrites=0,discordCalls=0,observations=[])
    for round_number in range(a.rounds):
        detail_ids=[]
        for band,(low,high) in enumerate(BANDS):
            for page in range(1,a.pages+1):
                url='https://www.8591.com.tw/v3/mall/list/21738?'+urlencode(dict(ware_type=2,price_start=low,price_end=high,time_sort=1,offset=(page-1)*10))
                row=fetch(Fetcher,url,'list',root,f'r{round_number}-b{band}-p{page}',a.delay)
                report['observations'].append(row)
                if page==1 and row.get('ids'):detail_ids.append(row['ids'][0])
        for identity in dict.fromkeys(detail_ids):
            report['observations'].append(fetch(Fetcher,'https://www.8591.com.tw/v3/mall/detail/'+identity,'detail',root,f'r{round_number}-d{identity}',a.delay,identity))
        (root/'report.private.json').write_text(json.dumps(report,ensure_ascii=False,indent=2),encoding='utf8')
    print(json.dumps(dict(observations=len(report['observations']),http200=sum(r.get('status')==200 for r in report['observations']),verifiedListPages=sum(r.get('pageHasProductRows',False) and bool(r.get('ids')) for r in report['observations']),paidRequests=0,productionWrites=0)))

def fetch(fetcher,url,kind,root,name,delay,identity=None):
    row=dict(kind=kind,url=url,observedAt=datetime.now(timezone.utc).isoformat());start=time.monotonic()
    try:
        r=fetcher.get(url,timeout=30,retries=1,follow_redirects=False)
        body=r.body
        if len(body)>8*1024*1024:raise ValueError('response_size')
        row.update(status=r.status,bytes=len(body),sha256=hashlib.sha256(body).hexdigest())
        (root/(name+'.private.html')).write_bytes(body)
        if r.status==200:row.update(inspect_page(r,kind,identity))
    except Exception as e:row.update(error=type(e).__name__)
    row['seconds']=round(time.monotonic()-start,3);time.sleep(delay);return row

if __name__=='__main__':main()
