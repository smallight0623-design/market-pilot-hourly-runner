import fs from 'node:fs/promises';
export function trackOwnedMemory({limitBytes=3*1024**3,rssLimitBytes=6*1024**3}={}){
 let busy=false,peakBytes=0,peakPssBytes=0,exceeded=false,error=null;
 async function sample(){if(busy)return;busy=true;try{
  const rows=[];for(const id of (await fs.readdir('/proc')).filter(n=>/^\d+$/.test(n))){try{const s=await fs.readFile('/proc/'+id+'/status','utf8');rows.push({id:Number(id),parent:Number(s.match(/^PPid:\s*(\d+)/m)?.[1]),rss:Number(s.match(/^VmRSS:\s*(\d+)/m)?.[1]??0)*1024});}catch{}}
  const owned=new Set([process.pid]);for(let changed=true;changed;){changed=false;for(const p of rows)if(owned.has(p.parent)&&!owned.has(p.id)){owned.add(p.id);changed=true;}}
  const active=rows.filter(p=>owned.has(p.id)),total=active.reduce((n,p)=>n+p.rss,0);let proportional=0;
  for(const p of active){try{const smaps=await fs.readFile('/proc/'+p.id+'/smaps_rollup','utf8'),match=smaps.match(/^Pss:\s*(\d+)/m);if(!match)throw Error('missing_pss');proportional+=Number(match[1])*1024;}catch(e){if(e.code!=='ENOENT'&&e.code!=='ESRCH')throw e;}}
  peakBytes=Math.max(peakBytes,total);peakPssBytes=Math.max(peakPssBytes,proportional);
  if(proportional>limitBytes||total>rssLimitBytes){exceeded=true;for(const p of active.filter(p=>p.id!==process.pid).reverse())try{process.kill(p.id,'SIGTERM');}catch{}}
 }catch(e){error=e.code??'memory_sampling_failed';}finally{busy=false;}}
 const timer=setInterval(()=>void sample(),1000);void sample();
 return{assertHealthy(){if(exceeded)throw Error('probe_memory_limit');if(error)throw Error('probe_memory_sampling_failed');},async stop(){clearInterval(timer);while(busy)await new Promise(r=>setTimeout(r,10));return{peakOwnedRssBytes:peakBytes,peakOwnedPssBytes:peakPssBytes,limitPssBytes:limitBytes,emergencyRssLimitBytes:rssLimitBytes,exceeded,error,measurement:'Node plus descendants: PSS apportions shared pages, conservative RSS independently bounded. Isolated recognition budget only; formal memory settings unchanged.'};}};
}
