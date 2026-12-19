import {createReadStream} from 'node:fs';import {createInterface} from 'node:readline';
const stages=new Set(['ready_committed','discovery_to_admission','preparation_state_commit','analysis_preparation','prepared_state_commit','local_result_commit','ai_analysis','publish_queue','render','delivery_intent_blob','delivery_intent_commit','discord_send_readback','delivery_confirm_commit','item_processing','recognition_checkpoint_read','image_download_and_save','image_download','image_save','image_blob_read','ai_image_panels','recognition','recognition_checkpoint_save','valuation_save','valuation_ledger_read','public_question_save','detail_fetch','detail_html_save','detail_capture_save']);
export function safeItemTiming(x){
 if(x?.event!=='item_stage_timing'||x.version!==1||!/^\d{1,20}$/.test(x.id??'')||!/^[A-Za-z0-9_.:-]{1,120}$/.test(x.runId??'')||!['collector','coordinator','adapter','render'].includes(x.scope)||!stages.has(x.stage)||!['completed','failed','observed'].includes(x.status)||!Number.isFinite(x.elapsedMs)||x.elapsedMs<0||x.elapsedMs>86400000)return null;
 if(![x.startedAt,x.finishedAt].every(t=>typeof t==='string'&&/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(t)&&Number.isFinite(Date.parse(t))))return null;
 const out=Object.fromEntries(['event','version','id','runId','scope','stage','startedAt','finishedAt','elapsedMs','status'].map(k=>[k,x[k]]));
 if(Number.isSafeInteger(x.images)&&x.images>=0&&x.images<=20)out.images=x.images;if(typeof x.reused==='boolean')out.reused=x.reused;return out;
}
export async function printItemTimings(file,{emit=x=>console.log(JSON.stringify(x))}={}){
 if(!file)return;let printed=0;const stream=createReadStream(file),lines=createInterface({input:stream,crlfDelay:Infinity});
 try{for await(const line of lines){if(line.length>2048||!line.startsWith('{')||!line.includes('item_stage_timing'))continue;let event;try{event=safeItemTiming(JSON.parse(line));}catch{}if(event){try{emit(event);}catch{}if(++printed>=4000)break;}}}catch{/* diagnostics never change business exit status */}finally{lines.close();stream.destroy();}
}
