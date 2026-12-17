import sys,time,threading,runpy,json
from pathlib import Path
import psutil
sys.path.insert(0,str(Path('app/recognition').resolve()))
from adopted import Recognizer
phase=['initialization'];peak={};stop=threading.Event();original=Recognizer.__init__
def init(self,*args,**kwargs):
 original(self,*args,**kwargs)
 def wrap(fn,label,after):
  def call(*a,**k):
   phase[0]=label
   try:return fn(*a,**k)
   finally:phase[0]=after
  return call
 self.skin.global_seeds=wrap(self.skin.global_seeds,'primary_global_features','primary_scan')
 self.skinScan=wrap(self.skinScan,'primary_scan','primary_finished')
 self.fixedReview.review=wrap(self.fixedReview.review,'optional_review','optional_finished')
Recognizer.__init__=init
def monitor():
 while not stop.wait(.05):
  try:
   p=psutil.Process();n=p.memory_info().rss+sum(c.memory_info().rss for c in p.children(recursive=True)if c.is_running());peak[phase[0]]=max(peak.get(phase[0],0),n)
  except psutil.Error:pass
thread=threading.Thread(target=monitor,daemon=True);thread.start()
try:
 sys.argv=['app/recognition/missed_products_acceptance.py','memory-product.json','2421052227'];runpy.run_path(sys.argv[0],run_name='__main__')
finally:
 stop.set();thread.join(1);print(json.dumps(dict(event='recognition_memory_by_stage',peakMiB={k:v/2**20 for k,v in peak.items()},productionWrites=0,paidRequests=0)),flush=True)
