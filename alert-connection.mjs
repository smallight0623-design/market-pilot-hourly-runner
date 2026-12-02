// No credential or provider response is logged, including errors.
try{
 if(process.env.GITHUB_RUN_ATTEMPT!=='1')throw Error();
 const u=new URL(process.env.ALERT_WEBHOOK);if(u.origin!=='https://discord.com'||u.username||u.password||u.search||u.hash||!/^\/api(?:\/v10)?\/webhooks\/\d{17,20}\/[A-Za-z0-9._-]{20,200}$/.test(u.pathname))throw Error();
 const remote=async(url,init={})=>{const r=await fetch(url,{...init,redirect:'error',signal:AbortSignal.timeout(15000)});if(!r.ok)throw Error();return r.json();};
 const hook=await remote(u);if(hook.guild_id!=='1564221948190265454'||hook.channel_id!=='1577502958709637280'||hook.id!==u.pathname.split('/').at(-2))throw Error();
 const recipient=process.env.ALERT_RECIPIENT??'';if(recipient&&recipient!=='1393161397822820423')throw Error();
 const content=(recipient?'<@'+recipient+'> ':'')+'✅ 及時通知頻道已連線。這是連線測試，不是商品提醒；正式條件提醒尚未啟用。';
 const endpoint=new URL(u);endpoint.searchParams.set('wait','true');
 const sent=await remote(endpoint,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({content,allowed_mentions:{parse:[],...(recipient?{users:[recipient]}:{})}})});
 if(!/^\d{17,20}$/.test(sent.id??'')||sent.channel_id!==hook.channel_id||sent.webhook_id!==hook.id)throw Error();
 const read=new URL(u);read.pathname+='/messages/'+sent.id;const checked=await remote(read);
 if(checked.id!==sent.id||checked.channel_id!==hook.channel_id||checked.webhook_id!==hook.id||checked.content!==content||(recipient?checked.mentions?.length!==1||checked.mentions[0].id!==recipient:checked.mentions?.length))throw Error();
 console.log(JSON.stringify({status:'confirmed',guildId:hook.guild_id,channelId:hook.channel_id,messageId:checked.id}));
}catch{console.error('alert_connection_not_confirmed');process.exitCode=1;}
