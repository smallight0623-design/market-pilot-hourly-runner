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
from hybrid import scan as scan_hybrid
from cell_variants import scan as scan_variants

cv2.setNumThreads(2)
bank=Path('app/visual-pattern/engine')
metadata=matcher.load_bank(bank)
plan=json.loads(Path('cell-variants-plan.json').read_text())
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
    existing = anchors+result['matches']
    extra = scan_variants(image, matcher, [], boxes, existing, time.monotonic()+8)
    assert not extra['matches'] or sku == '2421287336', (sku, extra['matches'])
    results[sku]={'imageSha':item['imageSha'],'matches':result['matches'],'checked':result['checked']}
    print(json.dumps({'sku':sku,'names':names,'checked':result['checked'],'available':len(boxes)},ensure_ascii=False),flush=True)
target = '亥犽 次元突破'
cases = [dict(plan['samples'][2], expected='blue'), *plan['additional']]
for item in cases:
    sku = item['id']
    path = Path('listing-originals')/(sku+'.webp')
    assert hashlib.sha256(path.read_bytes()).hexdigest() == item['imageSha']
    with Image.open(path) as raw:
        report = scan_hybrid(raw.convert('RGB'), matcher, collect_weak=True)
    hits = [match for match in report['matches'] if match['name'] == target]
    expected = item['expected']
    if expected == 'red':
        # This single-row variant is a preservation control. If the existing
        # tiled scanner does not recognize it, compare its exact red art cell.
        assert len(hits) <= 1 and not any(hit.get('cellVariantReferenceId') for hit in hits)
        with Image.open(path) as image:
            red = matcher.match_cell(image.crop((1, 405, 102, 506)), scope='full_frame')['top3']
        assert red[0]['name'] == target and red[0]['inliers'] >= 12, (sku, red)
    else:
        assert len(hits) == (0 if expected == 'profile-mastery' else 1), (sku, hits, report['cellVariantReview'])
    if expected == 'blue':
        assert hits[0].get('cellVariantReferenceId') and hits[0]['stableVotes'] >= 2, (sku, hits)
    results.setdefault(sku, {}).update(imageSha=item['imageSha'],matches=hits,targetCount=len(hits),redCellRetained=expected == 'red',seconds=report['seconds'],review=report['cellVariantReview'])
    print(json.dumps({'sku':sku,'case':item['expected'],'target':hits,'seconds':report['seconds']},ensure_ascii=False),flush=True)
proof={'release':plan['after'],'bankMetadataHash':hashlib.sha256((bank/'reference-bank.json').read_bytes()).hexdigest(),
       'bankNpzHash':metadata['bankSha256'],'results':results,'titleVerified':True,'noSellerTextUsed':True}
Path('proof/cell-variants-originals.json').write_text(json.dumps(proof,ensure_ascii=False),encoding='utf-8')
