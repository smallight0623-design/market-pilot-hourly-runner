import json,sys,time
from pathlib import Path
import cv2
from PIL import Image
sys.path.insert(0,str(Path('../app/recognition/skin-core').resolve()))
import matcher,hybrid,portrait_regions
cv2.setNumThreads(2)
matcher.load_bank('.')
real_scan=portrait_regions.scan
def run(path,force):
    calls=[]
    def scan(*args,**kwargs):
        if kwargs.get('resume')=={}:
            if force:
                checks=iter([False,False,True])
                end=args[2]
                kwargs['clock']=lambda: end if next(checks,True) else end-1
            else:
                args=(*args[:2],time.monotonic()+65,*args[3:])
        result=real_scan(*args,**kwargs)
        if kwargs.get('resume') is not None:
            calls.append((result['status'],result['nextRegion']))
        return result
    hybrid.scan_portraits=scan
    value=hybrid.scan(Image.open(path).convert('RGB'),matcher,budget=90,collect_weak=True)
    return value,calls
def proof(v):
    return [(m['libraryId'],m['box'],m['inliers'],m.get('route')) for m in v['matches']]
samples={'2421281296':[19],'2421282076':[1,2],'2421282095':[1,2]}
for sku,indices in samples.items():
    for i in indices:
        p=f'dec26-retry-{sku}-{i}.private.webp'
        baseline,_=run(p,False)
        candidate,calls=run(p,True)
        assert proof(baseline)==proof(candidate),(sku,i,proof(baseline),proof(candidate))
        assert baseline['status']==candidate['status']=='scanned_selected_routes',(sku,i,calls)
        hist=json.loads(Path(f'dec26-retry-{sku}-historical.private.json').read_text(encoding='utf8'))['images'][i-1]
        old_shop=hist['skins'].get('shopRegions') or {}
        shop=candidate['shopRegions'] or {}
        assert {m['libraryId'] for m in old_shop.get('matches',[])}=={m['libraryId'] for m in shop.get('matches',[])},(sku,i)
        if sku=='2421281296':
            assert calls[0][0]=='partial' and calls[1][0]=='completed' and shop['retry']['status']=='completed',calls
        print(json.dumps(dict(sku=sku,image=i,status=candidate['status'],matches=len(candidate['matches']),shopMatches=len(shop.get('matches',[])),retry=calls)),flush=True)
