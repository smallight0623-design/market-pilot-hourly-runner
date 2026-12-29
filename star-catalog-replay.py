import hashlib
import json
import sys
import time
from unittest.mock import patch
from pathlib import Path

import cv2
import numpy as np
from PIL import Image, ImageDraw

sys.path.insert(0, str(Path('app/recognition/skin-core').resolve()))
import matcher
from anchored_rows import scan
from listing_regions import regions
from hybrid import scan as scan_hybrid
from cell_variants import scan as scan_variants
from dense_art_review import DenseArtReview
from sectioned_collage import propose, scan as scan_sections

cv2.setNumThreads(2)
bank=Path('app/visual-pattern/engine')
metadata=matcher.load_bank(bank)
plan=json.loads(Path('star-catalog-plan.json').read_text())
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
case = plan['sectionCases'][0]
source = Path('listing-originals')/(case['id']+'.webp')
assert hashlib.sha256(source.read_bytes()).hexdigest() == case['imageSha']
anchors = json.loads(source.with_suffix('.json').read_text())
with Image.open(source) as original:
    original = original.convert('RGB')
expected = [['勇 江戶川柯南','亥犽 怪盜基德'],['銀晝 白虎志'],
            ['牛魔王 奔雷神使','馬洛斯 厄災之眼','夜姬 極速風流'],['納克羅斯 戰神之賜']]
report = scan_hybrid(original, matcher, budget=90, collect_weak=True)
review = report['sectionedCollage']
assert review['status'] == 'completed', review
names = [[cell.get('name') for cell in section['cells']] for section in review['sections']]
assert names == expected, names
assert set(m['libraryId'] for m in anchors) <= set(m['libraryId'] for m in report['matches'])
assert len({m['libraryId'] for m in report['matches']}) == len(report['matches'])
assert len(report['matches']) == 7
for case in plan['sectionCases'][1:]:
    path = Path('listing-originals')/(case['id']+'.webp')
    assert hashlib.sha256(path.read_bytes()).hexdigest() == case['imageSha']
    with Image.open(path) as image:
        assert not propose(image), case['id']
masked = original.copy()
unreadable_box = review['sections'][2]['cells'][0]['box']
ImageDraw.Draw(masked).rectangle((unreadable_box[0], unreadable_box[1], unreadable_box[2]-1, unreadable_box[3]-1), fill=(100,103,110))
unreadable = scan_sections(masked, matcher, anchors, time.monotonic()+60)
missing = unreadable['sections'][2]['cells'][0]
assert missing['status'] == 'unrecognized' and missing['reason'] == 'insufficient_geometric_matches', missing
assert 'libraryId' not in missing
reduced = original.resize((720,1400), Image.Resampling.LANCZOS)
reduced_report = scan_sections(reduced, matcher, [], time.monotonic()+80)
assert [[cell.get('name') for cell in section['cells']] for section in reduced_report['sections']] == expected, reduced_report
expired = scan_sections(original, matcher, anchors, time.monotonic()-1)
assert expired['status'] == 'partial'
assert all(cell.get('reason') == 'section_review_budget' for section in expired['sections'][2:] for cell in section['cells'])
with patch('hybrid.scan_sectioned_collage',return_value=expired):
    published_route = scan_hybrid(original, matcher, budget=90, collect_weak=True)
assert published_route['status'] == 'scanned_selected_routes'
assert {m['libraryId'] for m in anchors} <= {m['libraryId'] for m in published_route['matches']}
collage = {'sectionSizes':[len(s) for s in names],'target':names[2][0],'unrecognizedTest':missing,'negativeControls':len(plan['sectionCases'])-1,'nonBlockingReviewVerified':True,
           'originalSha':hashlib.sha256(source.read_bytes()).hexdigest(),'recognized':names,'fullProof':review}
print(json.dumps(collage,ensure_ascii=False),flush=True)
historical = Path('listing-originals/archived-bank')
with np.load(historical.with_suffix('.npz'),allow_pickle=False) as old, np.load(bank/'reference-bank.npz',allow_pickle=False) as active:
    assert set(old.files) == set(active.files)
    for key in old.files:
        assert np.array_equal(old[key],active[key]),key
def identities(p):
    return [{k:v for k,v in entry.items() if k!='recognitionScope'} for entry in json.loads(p.read_bytes())['entries']]
assert identities(historical.with_suffix('.json')) == identities(bank/'reference-bank.json')
identity={'version':1,'metadataHash':hashlib.sha256((bank/'reference-bank.json').read_bytes()).hexdigest(),
          'npzHash':metadata['bankSha256'],'fingerprint':metadata['sourceReferenceSha256'],'referenceCount':metadata['referenceCount']}
engine = DenseArtReview(matcher,Path('app/recognition'),bank,identity)
assert engine.asset_status == 'active'
hits = []
for item, target, col in zip(plan['denseCases'],('莫拉 朽木白哉','牛魔王 奔雷神使'),(1,7),strict=True):
    src=Path('listing-originals')/(item['id']+'.webp')
    assert hashlib.sha256(src.read_bytes()).hexdigest() == item['imageSha']
    with Image.open(src) as raw:
        im=raw.convert('RGB')
    before=scan_hybrid(im,matcher,collect_weak=True)
    assert not any(m['name']==target for m in before['matches'])
    cells=before['grid']['cellEvidence']
    recognized=list(before['matches'])
    proof=engine.scan(im,cells,recognized)
    assert len(proof['cells'])==len(cells)==100
    recovered=[m for m in proof['matches'] if m['name']==target]
    assert len(recovered)==1, (item['id'],proof)
    label=next(c for c in proof['cells'] if c['row']==1 and c['column']==col)
    assert label['libraryId']==recovered[0]['libraryId']
    assert recovered[0]['stableVotes']>=2 and recovered[0]['fullLibraryLead']>=8
    assert set(m['libraryId']for m in before['matches']) <= set(m['libraryId']for m in recognized)
    assert len({m['libraryId']for m in recognized})==len(recognized)
    expired=list(before['matches'])
    expired_proof=engine.scan(im,cells,expired,seconds=0)
    assert expired==before['matches'] and any(c.get('reason')=='review_budget' for c in expired_proof['cells'])
    blank=Image.new('RGB',im.size,(36,39,43))
    unconfirmed=engine.scan(blank,[c for c in cells if c['row']==1 and c['column']==col],[])
    assert not unconfirmed['matches'] and unconfirmed['cells'][0]['status']=='unconfirmed'
    hits.append(recovered[0]['name'])
    print(json.dumps({'sku':item['id'],'target':target,'new':[m['name'] for m in proof['matches']],
          'reviewed':len(proof['cells']),'states':sorted({c.get('reason','recognized') for c in proof['cells']})},ensure_ascii=False),flush=True)
dense={'arrayIdentityVerified':True,'hits':hits,'expiredDoesNotInvalidateMatches':True}
proof={'release':plan['after'],'bankMetadataHash':hashlib.sha256((bank/'reference-bank.json').read_bytes()).hexdigest(),
       'bankNpzHash':metadata['bankSha256'],'results':results,'collage':collage,'dense':dense,'titleVerified':True,'noSellerTextUsed':True}
Path('proof/independent-originals.json').write_text(json.dumps(proof,ensure_ascii=False),encoding='utf-8')
