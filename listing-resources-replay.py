import hashlib
import json
import sys
import time
from pathlib import Path

import cv2
from PIL import Image

sys.path.insert(0, str(Path('app/recognition/skin-core').resolve()))
import matcher
from anchored_rows import scan
from listing_regions import regions

cv2.setNumThreads(2)
bank=Path('app/visual-pattern/engine')
metadata=matcher.load_bank(bank)
plan=json.loads(Path('listing-resources-plan.json').read_text())
required={'2421290257':'筱清 蜜莉姆·拿渥','2421290176':'勇 江戶川柯南'}
results={}
for item in plan['samples']+plan['controls']:
    sku=item['id']
    image_path=Path('listing-originals')/(sku+'.webp')
    anchors_path=image_path.with_suffix('.json')
    anchors=json.loads(anchors_path.read_text()) if anchors_path.exists() else []
    assert hashlib.sha256(image_path.read_bytes()).hexdigest()==item['imageSha']
    with Image.open(image_path) as raw:
        image=raw.convert('RGB')
    boxes=regions(image)
    result=scan(image,matcher,time.monotonic()+18,anchors=anchors,regions=boxes)
    names=[m['name'] for m in result['matches']]
    if sku in required:
        assert required[sku] in names, (sku,names,result['checked'])
    else:
        assert '勇 江戶川柯南' not in names and '筱清 蜜莉姆·拿渥' not in names, (sku,names)
    if sku.startswith('negative-'):
        assert not names, (sku,names)
    results[sku]={'imageSha':item['imageSha'],'matches':result['matches'],'checked':result['checked']}
    print(json.dumps({'sku':sku,'names':names,'checked':result['checked'],'available':len(boxes)},ensure_ascii=False),flush=True)
proof={'release':plan['after'],'bankMetadataHash':hashlib.sha256((bank/'reference-bank.json').read_bytes()).hexdigest(),
       'bankNpzHash':metadata['bankSha256'],'results':results,'titleVerified':True}
Path('proof/listing-resources-originals.json').write_text(json.dumps(proof,ensure_ascii=False),encoding='utf-8')
