import fs from'node:fs/promises';import{pathToFileURL}from'node:url';
export function verifiedReport(v){if(!['sent','already_sent'].includes(v?.status)||!/^\d{17,20}$/.test(v.messageId??'')||!/^\d{17,20}$/.test(v.channel??''))throw Error('weekly_report_delivery_not_confirmed');return {status:v.status,messageId:v.messageId,channel:v.channel};}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){const b=await fs.readFile(process.argv[2]);if(b.length>16384)throw Error('report_receipt_too_large');console.log(JSON.stringify(verifiedReport(JSON.parse(b))));}
