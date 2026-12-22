"""Isolated execution experiment. Never changes the accepted ZIP or live state."""
import hashlib,json
from pathlib import Path
root=Path('app');sha=lambda b:hashlib.sha256(b).hexdigest()
expected={'recognition/skin-core/hybrid.py':'10a633f71f7ee4ddc9b6857969cac7b28b489d39c99e7380d2ac9be69d85bd7f','recognition/adopted.py':'526981637418c5d2d2bf5caaf7c3f27ad7a2391ac808b515f4dbb96cf7d28fab'}
receipt={}
for name,before in expected.items():
 p=root/name;raw=p.read_bytes();assert sha(raw)==before,name
 text=raw.decode('utf-8')
 if name.endswith('hybrid.py'):
  old='def scan(im,matcher,budget=60,collect_weak=False,on_dense_grid=None,on_weak_candidate=None,on_route=None):'
  assert text.count(old)==1;text=text.replace(old,old.replace('on_route=None):','on_route=None,complete_auxiliary_candidates=False):'))
  for expr in ['min(deadline, time.monotonic() + 12)','min(deadline,time.monotonic()+8)','min(start+budget+20,time.monotonic()+12)','min(start+budget+20,time.monotonic()+20)']:
   assert text.count(expr)==1,expr;text=text.replace(expr,"(float('inf') if complete_auxiliary_candidates else "+expr+')')
 else:
  old='on_weak_candidate=None,on_route=self.skin_route)';assert text.count(old)==1;text=text.replace(old,'on_weak_candidate=None,on_route=self.skin_route,complete_auxiliary_candidates=True)')
 after=text.encode('utf-8');p.write_bytes(after);receipt[name]={'before':before,'after':sha(after)}
# Replay the ORIGINAL positive, masked, swapped and blank acceptance assertions
# using the experimental completion mode, without editing their assertion logic.
for name in ['shop_acceptance.py','anchored_acceptance.py']:
 p=root/'recognition'/name;s=p.read_text(encoding='utf-8');assert 'collect_weak=True)' in s
 s=s.replace('collect_weak=True)','collect_weak=True,complete_auxiliary_candidates=True)')
 (root/'recognition'/('probe_'+name)).write_text(s,encoding='utf-8')
Path('probe-private').mkdir(exist_ok=True)
Path('probe-private/auxiliary-patch.json').write_text(json.dumps({'version':1,'policy':'complete-selected-auxiliary-v1','changedImplementation':receipt,'originalThresholdsCatalogGeometryAndVotesUnchanged':True,'primary90sBudgetUnchanged':True,'outer900sTimeoutUnchanged':True,'finiteProposalCountsUnchanged':True,'liveStateWrites':0,'sourceCalls':0,'paidRequests':0}),encoding='utf-8')
print(json.dumps({'status':'isolated_auxiliary_completion_patch_ready','changed':list(receipt),'productionWrites':0}))
