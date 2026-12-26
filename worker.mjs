import channels from './data/channels.json';
import direct from './data/direct-tr.json';
const approved=channels.filter(c=>c.approved===true&&typeof c.rightsEvidence==='string'&&c.rightsEvidence.startsWith('https://')&&/^asp:[a-z0-9-]+$/.test(c.id));
const manifest={id:'io.armageddon.live',version:'0.5.1',name:'ARMAGEDDON LIVE',description:'Türkiye • Doğrudan yayınlar ve TvVoo',resources:['catalog','meta','stream'],types:['tv'],idPrefixes:['asp:'],catalogs:[{type:'tv',id:'asp-live',name:'ARMAGEDDON LIVE'},{type:'tv',id:'asp-direct',name:'Türkiye • Doğrudan',extra:[{name:'search'},{name:'skip'}]}]};
const meta=c=>({id:c.id,type:'tv',name:c.name,...(c.poster?{poster:c.poster}:{})});
function json(body,status=200){return new Response(JSON.stringify(body),{status,headers:{'Content-Type':'application/json','Access-Control-Allow-Origin':'*','Access-Control-Allow-Methods':'GET, OPTIONS','Access-Control-Allow-Headers':'Content-Type','Cache-Control':'no-store'}});}

// Optional third-party addon. Resolve on the viewer's connection, never store signed URLs.
const origin='https://tvvoo.stremio-italia.eu';
const regions='tr it uk fr de pt es al nl ar bk ru ro pl bg'.split(' ');
const names=['Türkiye','İtalya','Birleşik Krallık','Fransa','Almanya','Portekiz','İspanya','Arnavutluk','Hollanda','Arapça','Balkanlar','Rusya','Romanya','Polonya','Bulgaristan'];
const tvvoo={id:'io.armageddon.live.tvvoo',name:'ARMAGEDDON LIVE • TvVoo',version:'1.0.0',
 description:'TvVoo üzerinden canlı TV',types:['tv'],idPrefixes:['vavoo_'],resources:['catalog','meta','stream'],
 catalogs:regions.map((code,i)=>({type:'tv',id:'vavoo_tv_'+code,name:'TvVoo • '+names[i],extra:[{name:'search'},{name:'skip'}]}))};
function external(path){
 if(path==='/manifest.json')return json(tvvoo);
 const catalog=path.match(/^\/catalog\/tv\/vavoo_tv_([a-z]{2})(?:\/[^/]+)?\.json$/);
 const item=path.match(/^\/(meta|stream)\/tv\/([^/]+)\.json$/);
 let valid=catalog&&regions.includes(catalog[1]);
 if(item){
  try{
   const id=decodeURIComponent(item[2]);
   valid=id.startsWith('vavoo_')&&regions.some(code=>id.endsWith('|group:'+code));
  }catch{return json({error:'Invalid ID'},400);}
 }
 if(!valid)return json({error:'Not found'},404);
 return new Response(null,{status:307,headers:{Location:origin+path,'Cache-Control':'no-store','Access-Control-Allow-Origin':'*'}});
}

const registry=env=>env.CHECKS.get(env.CHECKS.idFromName('tr-v1'));
async function readPart(url,limit){
 const r=await fetch(url,{redirect:'error',signal:AbortSignal.timeout(6500),headers:{'Cache-Control':'no-cache'}});
 if(!r.ok||!r.body){await r.body?.cancel();throw Error('unavailable')}
 const reader=r.body.getReader(), out=new Uint8Array(limit);
 let n=0;
 try{while(n<limit){
  const {done,value}=await reader.read();if(done)break;
  const part=value.subarray(0,limit-n);out.set(part,n);n+=part.length;
 }}finally{await reader.cancel()}
 return out.subarray(0,n);
}
const decode=b=>new TextDecoder().decode(b);
async function plays(url){
 try{
  const host=new URL(url).hostname;
  for(let step=0;step<4;step++){
   const b=await readPart(url,step===0?65536:32768);
   if(b.length>4096&&[0,188,376,564,752].every(i=>b[i]===71))return true;
   if(b.length>4096&&['styp','moof'].includes(decode(b.slice(4,8))))return true;
   const body=decode(b).trim();
   if(!body.startsWith('#EXTM3U'))return false;
   const lines=body.split(/\r?\n/).map(x=>x.trim()).filter(x=>x&&!x.startsWith('#'));
   const link=body.includes('#EXTINF:')?lines.at(-2)||lines[0]:lines[0];
   if(!link)return false;
   const next=new URL(link,url);
   if(next.protocol!=='https:'||next.hostname!==host||next.port||next.username||next.password)return false;
   url=next.href;
  }
 }catch{}
 return false;
}
async function discover(c){
 if(!c.page)return [];
 try{
  const html=decode(await readPart(c.page,1200000)).replaceAll('\\/','/');
  const candidates=html.match(/https:\/\/[a-zA-Z0-9.-]+\/[\w./-]+\.m3u8(?![?\w])/g)||[];
  return [...new Set(candidates)].filter(url=>c.rules.some(([host,key])=>new URL(url).hostname===host&&url.toLowerCase().includes(key))).slice(0,2);
 }catch{return []}
}
async function inspect(c,old={}){
 const sources=[...c.sources];
 for(const x of old.sources||[])if(x.auto&&!sources.some(y=>y.url===x.url))sources.push(x);
 const found=await discover(c);
 for(const url of found)if(!sources.some(x=>x.url===url))sources.push({url,provider:'Yayıncı',auto:true});
 const tested=[];
 for(const s of sources.slice(0,5)){
  const ok=await plays(s.url);
  const last=old.sources?.find(x=>x.url===s.url);
  if(!ok&&s.auto&&!last)continue;
  const failures=ok?0:Math.min(3,(last?.failures||0)+1);
  if(s.auto&&failures===3&&!found.includes(s.url))continue;
  tested.push({...s,failures});
 }
 tested.sort((a,b)=>a.failures-b.failures||Number(found.includes(b.url))-Number(found.includes(a.url)));
 return {time:Date.now(),sources:tested};
}
export class Monitor {
 constructor(ctx){this.db=ctx.storage;this.ctx=ctx}
 async alarm(){
  await this.fetch(new Request('https://internal/check',{method:'POST'}));
 }
 async fetch(req){
  const state=(await this.db.get('state'))||{cursor:0,rows:{}};
  const elapsed=Date.now()-(Date.parse(state.updated)||0);
  if(req.method==='GET'&&elapsed>180000&&await this.db.getAlarm()===null){
   await this.db.setAlarm(Date.now()+150000);
   this.ctx.waitUntil(this.alarm());
  }
  if(req.method==='POST'&&elapsed>90000&&!this.running){
   this.running=true;
   try{
   const batch=Array.from({length:4},(_,i)=>direct[(state.cursor+i)%direct.length]);
   await Promise.all(batch.map(async c=>{state.rows[c.id]=await inspect(c,state.rows[c.id])}));
   state.cursor=(state.cursor+4)%direct.length;
   state.updated=new Date().toISOString();
   await this.db.put('state',state);
   }finally{
    this.running=false;
    await this.db.setAlarm(Date.now()+150000);
   }
  }
  return json(state);
 }
}
async function snapshot(env){
 if(!env?.CHECKS)return {rows:{}};
 try{return await (await registry(env).fetch('https://internal/state')).json()}catch{return {rows:{}}}
}
function usable(c,state){
 const row=state.rows[c.id];
 if(!row||Date.now()-row.time>6*3600000)return c.sources;
 const good=row.sources.filter(s=>s.failures<3);
 return good.length?good:row.sources.length?row.sources:c.sources;
}

export default {
 async scheduled(event,env){
  const res=await registry(env).fetch('https://internal/check',{method:'POST'});
  if(!res.ok)throw Error('Monitor failed');
  await res.body.cancel();
 },
 async fetch(request,env){

 if(request.method==='OPTIONS')return json({});
 if(request.method!=='GET')return json({error:'Method not allowed'},405);
 const path=new URL(request.url).pathname;
 if(path.startsWith('/tvvoo/'))return external(path.slice(6));
 if(path==='/'||path==='/health'){
  const state=await snapshot(env);
  const rows=Object.values(state.rows);
  return json({status:'ok',channels:approved.length+direct.length,monitor:!!env?.CHECKS,lastCheck:state.updated||null,checked:rows.length,healthy:rows.filter(r=>r.sources.some(s=>s.failures===0)).length,backups:direct.filter(c=>c.backup).length});
 }
 if(path==='/manifest.json')return json(manifest);
 const legacy=path.match(/^\/catalog\/tv\/(asp-live|asp-direct)(?:\/([^/]+))?\.json$/);
 if(legacy){
  const params=new URLSearchParams(legacy[2]||'');
  const skip=Number(params.get('skip')||0);
  if(!Number.isSafeInteger(skip)||skip<0)return json({metas:[]});
  const q=(params.get('search')||'').toLocaleLowerCase('tr');
  const local=approved.map(meta).concat(direct.map(c=>({...meta(c),name:c.name+' • Direkt',posterShape:'square'})));
  const page=items=>json({metas:items.filter(x=>!q||x.name.toLocaleLowerCase('tr').includes(q)).slice(skip)});
  if(legacy[1]==='asp-direct')return page(direct.map(meta));
  try{
   const res=await fetch(origin+'/catalog/tv/vavoo_tv_tr.json',{signal:AbortSignal.timeout(12000)});
   if(!res.ok)throw Error();
   const {metas}=await res.json();
   const remote=metas.filter(x=>x.id?.startsWith('vavoo_')&&x.id.endsWith('|group:tr')).map(x=>({...x,id:'asp:'+x.id}));
   return page(local.concat(remote));
  }catch{return local.length?page(local):json({error:'Catalog unavailable'},502);}
 }
 const match=path.match(/^\/(meta|stream)\/tv\/([^/]+)\.json$/);
 if(match){let id;try{id=decodeURIComponent(match[2]);}catch{return json({error:'Invalid ID'},400);}
 if(id.startsWith('asp:vavoo_')&&id.endsWith('|group:tr')){
  const route='/'+match[1]+'/tv/'+encodeURIComponent(id.slice(4))+'.json';
  if(match[1]==='stream')return external(route);
  try{
   const res=await fetch(origin+route,{signal:AbortSignal.timeout(12000)});
   const {meta:m}=await res.json();
   if(!res.ok||!m)return json({error:'Not found'},404);
   return json({meta:{...m,id,videos:[{id,title:m.name}]}});
  }catch{return json({error:'Metadata unavailable'},502);}
 }
 const feed=direct.find(x=>x.id===id);
 if(feed){
  if(match[1]==='meta')return json({meta:{...meta(feed),videos:[{id,title:feed.name}]}});
  const state=await snapshot(env);
  const sources=usable(feed,state);
  const streams=sources.map(s=>({name:'Direkt • '+s.provider,title:feed.name,url:s.url,behaviorHints:{isLive:true}}));
  if(feed.backup&&sources.every(s=>s.failures>=3)){
   try{
    const reply=await fetch(origin+'/stream/tv/'+encodeURIComponent(feed.backup)+'.json',{signal:AbortSignal.timeout(5000)});
    const backup=(await reply.json()).streams.find(s=>s.name==='NoFreeze'&&s.url.startsWith(origin+'/live/manifest.m3u8?'));
    if(backup)streams.unshift({...backup,name:'Yedek • TvVoo'});
   }catch{}
  }
  return json({streams,cacheMaxAge:0});
 }
 const c=approved.find(x=>x.id===id);
 if(match[1]==='meta')return c?json({meta:meta(c)}):json({error:'Not found'},404);
 return json({streams:(c?.streams||[]).filter(s=>typeof s.url==='string'&&s.url.startsWith('https://')).map(s=>({url:s.url,name:'ARMAGEDDON LIVE'}))});}
 return json({error:'Not found'},404);
}};
