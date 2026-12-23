import assert from 'node:assert/strict';
import {deliveryBands} from './app/market-sources.mjs';
import {modelDocumentRoute} from './app/pricing-document.mjs';
import {digest} from './app/cloud-state/storage.mjs';

export function shadowDiscord(){
  const routes=[...deliveryBands.filter(band=>band.output==='discord'),modelDocumentRoute];
  const env={},webhooks=new Map(),messages=new Map();
  for(const [index,route] of routes.entries()){
    const id=String(1569000000000000100n+BigInt(index)),url=`https://discord.com/api/webhooks/${id}/${'x'.repeat(68)}`;
    env[route.webhookEnv]=url;webhooks.set(id,{id,type:1,channel_id:route.channelId,guild_id:route.guildId??'1411392657992978545'});
  }
  let posts=0;
  return {env,get posts(){return posts;},async fetcher(url,init={}){
    const endpoint=new URL(url),parts=endpoint.pathname.split('/'),target=webhooks.get(parts[3]);
    assert.equal(endpoint.origin,'https://discord.com');assert(target,'shadow_route_unknown');
    const method=init.method??'GET';
    if(method==='GET'&&parts.length===5)return {ok:true,status:200,json:async()=>target};
    if(method==='GET'&&parts[5]==='messages'){
      const message=messages.get(parts[6]);assert(message,'shadow_readback_missing');
      return {ok:true,status:200,json:async()=>structuredClone(message)};
    }
    assert.equal(method,'POST');
    const payload=init.body instanceof FormData?JSON.parse(init.body.get('payload_json')):JSON.parse(init.body);
    const id=String(1568000000000000000n+BigInt('0x'+digest([target.id,payload]).slice(0,13)));
    assert(!messages.has(id),'shadow_duplicate_post');posts++;
    const attachments=(payload.attachments??[]).map((file,index)=>({id:String(1567000000000000000n+BigInt(index)),filename:file.filename,size:null}));
    const embeds=(payload.embeds??[]).map(embed=>{
      if(!embed.image?.url?.startsWith('attachment://'))return embed;
      const filename=embed.image.url.slice(13),file=attachments.find(item=>item.filename===filename);assert(file);
      return {...embed,image:{url:`https://cdn.discordapp.com/attachments/${target.channel_id}/${file.id}/${encodeURIComponent(filename)}`,width:100,height:100}};
    });
    const message={id,channel_id:target.channel_id,webhook_id:target.id,content:payload.content,embeds,attachments};
    messages.set(id,message);return {ok:true,status:200,json:async()=>structuredClone(message)};
  }};
}
