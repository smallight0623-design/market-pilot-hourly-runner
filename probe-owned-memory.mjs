import fs from 'node:fs/promises';
export function trackOwnedMemory({limitBytes=3*1024**3}={}){
 let busy=false,peakBytes=0,exceeded=false,error=null;
 async function sample(){if(busy)return;busy=true;try{
  const rows=[];for(const id of (await fs.readdir('/proc')).filter(n=>/^\d+$/.test(n))){try{const s=await fs.readFile('/proc/'+id+'/status','utf8');rows.push({id:Number(id),parent:Number(s.match(/^PPid:\s*(\d+)/m)?.[1]),rss:Number(s.match(/^VmRSS:\s*(\d+)/m)?.[1]??0)*1024});}catch{}}
  const owned=new Set([process.pid]);for(let changed=true;changed;){changed=false;for(const p of rows)if(owned.has(p.parent)&&!owned.has(p.id)){owned.add(p.id);changed=true;}}
  const total=rows.filter(p=>owned.has(p.id)).reduce((n,p)=>n+p.rss,0);peakBytes=Math.max(peakBytes,total);
  if(total>limitBytes){exceeded=true;for(const p of rows.filter(p=>owned.has(p.id)&&p.id!==process.pid).reverse())try{process.kill(p.id,'SIGTERM');}catch{}}
 }catch(e){error=e.code??'memory_sampling_failed';}finally{busy=false;}}
 const timer=setInterval(()=>void sample(),1000);void sample();
 return{assertHealthy(){if(exceeded)throw Error('probe_memory_limit');if(error)throw Error('probe_memory_sampling_failed');},async stop(){clearInterval(timer);while(busy)await new Promise(r=>setTimeout(r,10));return{peakOwnedRssBytes:peakBytes,limitBytes,exceeded,error,measurement:'Sum of Node and descendant RSS; shared pages may be counted repeatedly.'};}};
}
