export const listUrl='https://www.8591.com.tw/v3/mall/list/21738?ware_type=2&price_start=1000&price_end=3000&time_sort=1';
export function createTrafficBudget(){let active=false,pageData=0,total=0;return{begin(){active=true;pageData=0;},end(){active=false;},take(type){if(!active)return 'idle';if(total>=768)return 'browser_request_limit';if(['document','xhr','fetch'].includes(type)&&pageData>=32)return 'browser_data_request_limit';total++;if(['document','xhr','fetch'].includes(type))pageData++;return 'allow';}};}
export function accessStop(status,text=''){
 if([401,403,429].includes(status))return 'origin_'+status;
 if(/Request failed with status code 429|訪問過於頻繁|請求過於頻繁/.test(text))return 'origin_429_notice';
 if(/verify (?:you are|that you are) human|just a moment|人機驗證|驗證您是人類|access denied/i.test(text))return 'access_notice';
 return null;
}
export function sampleUrls(links){const out=[];for(const value of links){let u;try{u=new URL(value,listUrl);}catch{continue;}if(u.origin!=='https://www.8591.com.tw'||u.username||u.password||u.search||u.hash||!/^\/v3\/mall\/detail\/\d{1,20}$/.test(u.pathname))continue;if(!out.includes(u.href))out.push(u.href);if(out.length===2)break;}return out;}
export function browserDetailVerified({status,url,actualUrl,title,text,gallery,images}){
 const id=new URL(url).pathname.split('/').at(-1);
 const hasImage=Array.isArray(images)&&images.some(v=>{try{return new URL(v).origin==='https://uploadcdn.8591.com.tw';}catch{return false;}});
 return status===200&&actualUrl===url&&!accessStop(status,text)&&!!title?.trim()&&new RegExp('商品編號[：:]\\s*'+id+'(?:\\D|$)').test(text)&&/單件價格/.test(text)&&gallery===true&&hasImage;
}
