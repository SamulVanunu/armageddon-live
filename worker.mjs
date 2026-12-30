import artwork from './data/channel-art.json' with { type: 'json' };
import channels from './data/channels.json' with { type: 'json' };
import direct from './data/direct-tr.json' with { type: 'json' };
import serviceConfig from './data/services.json' with { type: 'json' };
import { buildPool, buildStateIndex, inferHeight, namesKey, poolStatus, providerRates, rankCandidates, selectPool } from './scripts/pool.mjs';
import { fetchService } from './scripts/services.mjs';
const approved=channels.filter(c=>c.approved===true&&typeof c.rightsEvidence==='string'&&c.rightsEvidence.startsWith('https://')&&/^asp:[a-z0-9-]+$/.test(c.id));
const manifest={id:'io.armageddon.live',version:'0.9.2',name:'ARMAGEDDON LIVE',description:'Türkiye • Doğrudan yayınlar ve TvVoo',resources:['catalog','meta','stream'],types:['tv'],idPrefixes:['asp:'],catalogs:[{type:'tv',id:'asp-live',name:'ARMAGEDDON LIVE'},{type:'tv',id:'asp-direct',name:'Türkiye • Doğrudan',extra:[{name:'search'},{name:'skip'}]}]};
const meta=c=>({id:c.id,type:'tv',name:c.name,...(c.poster?{poster:c.poster}:{})});
function channelArt(m){
 if(!m?.name||!m.id)return m;
 const slug=m.id.match(/^(?:asp:ds:|vavoo_ds_)(.+)$/)?.[1];
 const region=m.id.match(/\|group:([a-z]{2})$/)?.[1]||'tr';
 const key=m.name.replace(/ • Deneme$/,'').toUpperCase().normalize('NFKD')
   .replace(/^(4K TR: |\[[A-Z]+\] |\([A-Z]+\) )/,'')
   .replace(/( (?:FHD|UHD|SD|HEVC|HD\+?|RAW|H265|4K|\(BACKUP ?\d?\)|\(\d+P\)|\[NOT 24\/7\]|\(FHD\)|\(HD\)|\(SD\)|\d+ FPS))+$/,'')
   .replace(/[^A-Z0-9+]/g,'');
 const real=u=>typeof u==='string'&&u.startsWith('https://')&&!u.includes('placehold.co/');
 const selected=(slug&&artwork.ds[slug])||artwork.regions[region]?.[key];
 const logo=real(selected)?selected:real(m.logo)?m.logo:real(m.poster)?m.poster:null;
 if(!logo)return m;
 return {...m,logo,poster:logo,posterShape:'square',...(m.background?.includes('placehold.co/')?{background:logo}:{})};
}
function json(body,status=200){
 if(Array.isArray(body.metas))body.metas=body.metas.map(channelArt);
 if(body.meta)body.meta=channelArt(body.meta);
 return new Response(JSON.stringify(body),{status,headers:{'Content-Type':'application/json','Access-Control-Allow-Origin':'*','Access-Control-Allow-Methods':'GET, OPTIONS','Access-Control-Allow-Headers':'Content-Type','Cache-Control':'no-store'}});}

// Optional third-party addon. Resolve on the viewer's connection, never store signed URLs.
const origin='https://tvvoo.stremio-italia.eu';
const regions='tr it uk fr de pt es al nl ar bk ru ro pl bg'.split(' ');
const names=['Türkiye','İtalya','Birleşik Krallık','Fransa','Almanya','Portekiz','İspanya','Arnavutluk','Hollanda','Arapça','Balkanlar','Rusya','Romanya','Polonya','Bulgaristan'];
const tvvoo={id:'io.armageddon.live.tvvoo',name:'ARMAGEDDON LIVE • TvVoo',version:'1.4.2',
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
const sourceStore=env=>env.CHECKS.get(env.CHECKS.idFromName('sources-v1'));
const SOURCE_BATCH=8;
const SOURCE_SCAN_GAP_MS=90*1000;
const SOURCE_FALLBACK_REFRESH_MS=30*60*1000;
const SOURCE_RETRY_MS=5*60*1000;
function allowed(next){
 if(next.protocol!=='https:'||next.port||next.username||next.password)return false;
 const h=next.hostname.toLowerCase().replace(/\.$/,'');
 if(!h||h==='localhost'||h.endsWith('.localhost')||h.endsWith('.local')||h.endsWith('.internal')||h.endsWith('.home.arpa'))return false;
 if(h.includes(':')||/^\d+(?:\.\d+){3}$/.test(h)||h.startsWith('['))return false;
 return h.includes('.');
}
async function readPart(url,limit,info=null,depth=0){
 const r=await fetch(url,{redirect:'manual',signal:AbortSignal.timeout(6500),headers:{'Cache-Control':'no-cache'}});
 if(info&&depth<2&&[301,302,303,307,308].includes(r.status)&&r.headers.has('location')){
  await r.body?.cancel();
  const next=new URL(r.headers.get('location'),url);
  if(!allowed(next))throw Error('redirect');
  info.url=next.href;
  return readPart(next.href,limit,info,depth+1);
 }
 if(!r.ok||!r.body){await r.body?.cancel();throw Error('http-'+r.status)}
 const reader=r.body.getReader(), out=new Uint8Array(limit);
 let n=0;
 try{while(n<limit){
  const {done,value}=await reader.read();if(done)break;
  const part=value.subarray(0,limit-n);out.set(part,n);n+=part.length;
 }}finally{await reader.cancel()}
 return out.subarray(0,n);
}
const decode=b=>new TextDecoder().decode(b);
async function playsInner(url,report={}){
 const fail=why=>{report.reason=why;return false};
 try{
  const host=new URL(url).hostname;
  for(let step=0;step<4;step++){
   report.step=step+1;
   const info={url};
   const b=await readPart(url,host.endsWith('.medya.trt.com.tr')&&url.includes('m3u8')?1600000:65536,info);
   url=info.url;
   if(b.length>4096&&[0,188,376,564,752].every(i=>b[i]===71))return true;
   if(b.length>4096&&['styp','moof'].includes(decode(b.slice(4,8))))return true;
   const body=decode(b).trim();
   if(!body.startsWith('#EXTM3U'))return fail('unexpected-content');
   const lines=body.split(/\r?\n/).map(x=>x.trim()).filter(x=>x&&!x.startsWith('#'));
   const link=body.includes('#EXTINF:')?lines.at(-2)||lines[0]:lines[0];
   if(!link)return fail('empty-playlist');
   const next=new URL(link,url);
   if(!allowed(next))return fail('unapproved-host');
   url=next.href;
  }
 }catch(e){return fail(/^(http-\d+|redirect)$/.test(e.message)?e.message:['TimeoutError','AbortError'].includes(e.name)?'timeout':'network')}
 return fail('playlist-depth');
}
export async function plays(url,report={}){
 const started=Date.now();
 const ok=await playsInner(url,report);
 report.latencyMs=Date.now()-started;
 return ok;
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
  const check={};
  const ok=await plays(s.url,check);
  const last=old.sources?.find(x=>x.url===s.url);
  if(!ok&&s.auto&&!last)continue;
  const failures=ok?0:Math.min(3,(last?.failures||0)+1);
  if(s.auto&&failures===3&&!found.includes(s.url))continue;
  tested.push({...s,failures,check});
 }
 tested.sort((a,b)=>a.failures-b.failures||Number(found.includes(b.url))-Number(found.includes(a.url)));
 return {time:Date.now(),sources:tested};
}
const regionStore=(env,r)=>env.CHECKS.get(env.CHECKS.idFromName('tvvoo-'+r));
async function regionalStatus(env,r,details=false){
 const res=await regionStore(env,r).fetch('https://internal/region/'+r+(details?'?details=1':''));
 return res.json();
}
async function tvCheck(id){
 try{
  const res=await fetch(origin+'/stream/tv/'+encodeURIComponent(id)+'.json',{redirect:'manual',signal:AbortSignal.timeout(7500)});
  if(!res.ok){await res.body?.cancel();return ['http-'+res.status,0]}
  const links=(await res.json()).streams.filter(s=>/^https?:\/\//i.test(s.url));
  const candidates=links.filter(s=>s.url.startsWith(origin+'/live/manifest.m3u8?')||s.url.startsWith('https://vavoo.to/live2/'));
  const reasons=[];
  for(const s of candidates.slice(0,2)){
   const check={};
   if(await plays(s.url,check))return ['media',links.length];
   reasons.push(check.step+'-'+check.reason);
  }
  return [links.length?'links-only:'+(reasons.join(',')||'no-supported-url'):'empty',links.length];
 }catch{return ['error',0]}
}
async function scanRegion(db,r){
 const q=(query,...args)=>db.sql.exec(query,...args).toArray();
 q('CREATE TABLE IF NOT EXISTS tv(id TEXT PRIMARY KEY,name TEXT,t INTEGER DEFAULT 0,result TEXT,links INTEGER,success INTEGER)');
 q('CREATE INDEX IF NOT EXISTS by_time ON tv(t,id)');
 let sync=await db.get('sync')||0;
 let error=null;
 if(Date.now()-sync>86400000){
  try{
   const res=await fetch(origin+'/catalog/tv/vavoo_tv_'+r+'.json',{redirect:'manual',signal:AbortSignal.timeout(12000)});
   if(!res.ok)throw Error('catalog '+res.status);
   const items=(await res.json()).metas;
   const fresh=new Map(items.filter(x=>x.id?.startsWith('vavoo_')&&x.id.endsWith('|group:'+r)).map(x=>[x.id,x.name]));
   if(!fresh.size)throw Error('empty catalog');
   const previous=q('SELECT id,name FROM tv');
   if(fresh.size<previous.length*0.6)throw Error('partial catalog');
   for(const row of previous){
    if(!fresh.has(row.id))q('DELETE FROM tv WHERE id=?',row.id);
    else if(fresh.get(row.id)===row.name)fresh.delete(row.id);
   }
   for(const [id,name] of fresh)q('INSERT INTO tv(id,name) VALUES(?,?) ON CONFLICT(id) DO UPDATE SET name=excluded.name',id,name);
   sync=Date.now();await db.put('sync',sync);
  }catch(e){error=e.message.slice(0,70)}
 }
 const total=q('SELECT count(*) AS n FROM tv')[0].n;
 const batch=Math.max(1,Math.min(5,Math.ceil(total/270)));
 const work=q('SELECT id FROM tv ORDER BY t,id LIMIT ?',batch);
 await Promise.all(work.map(async({id})=>{
  const [result,links]=await tvCheck(id);
  q("UPDATE tv SET t=?,result=?,links=?,success=CASE WHEN ?='media' THEN ? ELSE success END WHERE id=?",Date.now(),result,links,result,Date.now(),id);
 }));
 const stats=q("SELECT count(*) total,count(result) checked,count(CASE WHEN result='media' THEN 1 END) media,count(CASE WHEN result LIKE 'links-only%' THEN 1 END) linksOnly,min(t) oldest FROM tv")[0];
 await db.put('summary',{region:r,sync,error,batch,updated:Date.now(),...stats});
}
function sourceRefreshMs(svc){
 const minutes=Number(svc?.refreshMinutes);
 return Number.isFinite(minutes)&&minutes>0?minutes*60000:SOURCE_FALLBACK_REFRESH_MS;
}
function sourceRefreshDue(svc,prev,now){
 if(!prev||!Number(prev.fetchedAt))return true;
 const gap=prev.ok===false?Math.min(sourceRefreshMs(svc),SOURCE_RETRY_MS):sourceRefreshMs(svc);
 return now-Number(prev.fetchedAt)>=gap;
}
function safeSourceError(e){
 const message=String(e?.message||'');
 return /^(http-\d+|timeout|fetch-failed|parse-failed|empty|invalid-endpoint|too-large)$/.test(message)?message:'fetch-failed';
}
function ensureSourceSchema(db){
 db.sql.exec('CREATE TABLE IF NOT EXISTS service_cache(id TEXT PRIMARY KEY,data TEXT)');
 db.sql.exec('CREATE TABLE IF NOT EXISTS source_checks(k TEXT PRIMARY KEY,t INTEGER,data TEXT)');
}
function cachedSourceServices(db){
 const out=[];
 for(const row of db.sql.exec('SELECT data FROM service_cache ORDER BY id').toArray()){
  try{
   const svc=JSON.parse(row.data);
   if(svc&&typeof svc.id==='string'&&Array.isArray(svc.channels))out.push(svc);
  }catch{}
 }
 return out;
}
function sourceStateFromDb(db,meta){
 ensureSourceSchema(db);
 const rows={};
 for(const row of db.sql.exec('SELECT k,data FROM source_checks').toArray()){
  try{rows[row.k]=JSON.parse(row.data)}catch{}
 }
 const checkedAt=Number(meta.checkedAt)||0;
 return {
  updated:checkedAt?new Date(checkedAt).toISOString():null,
  refreshedAt:Number(meta.refreshedAt)||0,
  version:Number(meta.version)||0,
  refresh:{refreshedAt:Number(meta.refreshedAt)||0,checkedAt,batchSize:SOURCE_BATCH,providers:meta.providers||{}},
  services:cachedSourceServices(db),
  rows,
 };
}
async function scanSources(db){
 ensureSourceSchema(db);
 const now=Date.now();
 const meta=(await db.get('sources:meta'))||{version:0,refreshedAt:0,checkedAt:0,providers:{}};
 const configured=new Set(serviceConfig.map(svc=>svc.id));
 for(const row of db.sql.exec('SELECT id FROM service_cache').toArray())if(!configured.has(row.id))db.sql.exec('DELETE FROM service_cache WHERE id=?',row.id);
 const providers={};
 for(const [id,p] of Object.entries(meta.providers||{}))if(configured.has(id))providers[id]=p;
 let refreshed=false;
 const due=serviceConfig.filter(svc=>sourceRefreshDue(svc,providers[svc.id],now));
 if(due.length){
  const results=await Promise.all(due.map(async svc=>{
   try{return {svc,data:await fetchService(svc)}}catch(e){return {svc,error:safeSourceError(e)}}
  }));
  for(const {svc,data,error} of results){
   const prev=providers[svc.id]||{};
   if(data){
    const cache={id:data.id,name:data.name,homepage:data.homepage,fetchedAt:data.fetchedAt,updatedAt:data.updatedAt,channels:data.channels};
    db.sql.exec('INSERT INTO service_cache(id,data) VALUES(?,?) ON CONFLICT(id) DO UPDATE SET data=excluded.data',svc.id,JSON.stringify(cache));
    providers[svc.id]={id:svc.id,name:svc.name,fetchedAt:data.fetchedAt,updatedAt:data.updatedAt||null,ok:true,error:null,channels:data.stats.channels,sources:data.stats.sources,warnings:data.stats.errors};
    refreshed=true;
   }else{
    providers[svc.id]={id:svc.id,name:svc.name,fetchedAt:now,updatedAt:prev.updatedAt||null,ok:false,error:error||'fetch-failed',channels:prev.channels||0,sources:prev.sources||0,warnings:Array.isArray(prev.warnings)?prev.warnings:[]};
   }
  }
  if(refreshed){meta.refreshedAt=now;meta.version=(Number(meta.version)||0)+1;}
 }
 meta.providers=providers;

 const targets=[];
 for(const svc of cachedSourceServices(db))for(const ch of svc.channels||[]){
  if(ch?.key&&Array.isArray(ch.sources)&&ch.sources.length)targets.push({healthKey:'svc:'+svc.id+':'+ch.key,serviceId:svc.id,channel:ch});
 }
 const validKeys=new Set(targets.map(t=>t.healthKey));
 for(const row of db.sql.exec('SELECT k FROM source_checks').toArray())if(!validKeys.has(row.k))db.sql.exec('DELETE FROM source_checks WHERE k=?',row.k);

 if(!refreshed&&now-(Number(meta.checkedAt)||0)>=SOURCE_SCAN_GAP_MS&&targets.length){
  const seen=new Map(db.sql.exec('SELECT k,t FROM source_checks').toArray().map(row=>[row.k,Number(row.t)||0]));
  targets.sort((a,b)=>(seen.get(a.healthKey)||0)-(seen.get(b.healthKey)||0)||a.healthKey.localeCompare(b.healthKey));
  const batch=targets.slice(0,SOURCE_BATCH);
  await Promise.all(batch.map(async target=>{
   const previousRow=db.sql.exec('SELECT data FROM source_checks WHERE k=?',target.healthKey).toArray()[0];
   let old=null;
   try{old=previousRow?JSON.parse(previousRow.data):null}catch{}
   const oldSources=Array.isArray(old?.sources)?old.sources:[];
   const tested=await Promise.all((target.channel.sources||[]).slice(0,4).map(async s=>{
    const check={};
    const ok=await plays(s.url,check);
    const last=oldSources.find(x=>x.url===s.url);
    const failures=ok?0:Math.min(3,(Number(last?.failures)||0)+1);
    return {url:s.url,provider:s.provider||'Servis',height:Number(s.height)||inferHeight(s.url),failures,check};
   }));
   const time=Date.now();
   db.sql.exec('INSERT INTO source_checks(k,t,data) VALUES(?,?,?) ON CONFLICT(k) DO UPDATE SET t=excluded.t,data=excluded.data',target.healthKey,time,JSON.stringify({time,sources:tested}));
  }));
  meta.checkedAt=Date.now();
 }
 await db.put('sources:meta',meta);
 return meta;
}
export class Monitor {
 constructor(ctx){this.db=ctx.storage;this.ctx=ctx;this.running=false;this.runningSources=false;this.lastSourceMeta=null}
 async runSourceScan(){
  if(this.runningSources)return this.lastSourceMeta||(await this.db.get('sources:meta'))||{version:0,refreshedAt:0,checkedAt:0,providers:{}};
  this.runningSources=true;
  try{
   this.lastSourceMeta=await scanSources(this.db);
   return this.lastSourceMeta;
  }finally{
   this.runningSources=false;
  }
 }
 async alarm(){
  const role=await this.db.get('role');
  if(role==='sources'){
   try{await this.runSourceScan()}
   finally{await this.db.setAlarm(Date.now()+150000)}
   return;
  }
  const region=await this.db.get('region');
  if(region){
   try{await scanRegion(this.db,region)}
   finally{await this.db.setAlarm(Date.now()+360000)}
   return;
  }
  await this.fetch(new Request('https://internal/check',{method:'POST'}));
 }
 async fetch(req){
  const u=new URL(req.url),r=u.pathname.split('/')[2];
  if(u.pathname.startsWith('/sources/')){
   if((await this.db.get('role'))!=='sources')await this.db.put('role','sources');
   if(u.pathname==='/sources/state'){
    const meta=(await this.db.get('sources:meta'))||{version:0,refreshedAt:0,checkedAt:0,providers:{}};
    const state=sourceStateFromDb(this.db,meta);
    if(Date.now()-(Number(meta.checkedAt)||0)>180000&&await this.db.getAlarm()===null){
     await this.db.setAlarm(Date.now()+150000);
     this.ctx.waitUntil(this.alarm());
    }
    return json(state);
   }
   if(req.method==='POST'&&u.pathname==='/sources/check'){
    await this.runSourceScan();
    if(await this.db.getAlarm()===null)await this.db.setAlarm(Date.now()+150000);
    const meta=(await this.db.get('sources:meta'))||{version:0,refreshedAt:0,checkedAt:0,providers:{}};
    return json(sourceStateFromDb(this.db,meta));
   }
   if(req.method==='POST'&&u.pathname==='/sources/tick'){
    const meta=(await this.db.get('sources:meta'))||{version:0,refreshedAt:0,checkedAt:0,providers:{}};
    if(await this.db.getAlarm()===null)await this.db.setAlarm(Date.now()+150000);
    if(Date.now()-(Number(meta.checkedAt)||0)>=SOURCE_SCAN_GAP_MS&&!this.runningSources)this.ctx.waitUntil(this.runSourceScan());
    return json({ok:true,refreshedAt:Number(meta.refreshedAt)||0,checkedAt:Number(meta.checkedAt)||0,version:Number(meta.version)||0});
   }
   return json({error:'Not found'},404);
  }
  if(u.pathname.startsWith('/region/')&&regions.includes(r)){
   const summary=await this.db.get('summary');
   if((await this.db.get('region'))!==r||await this.db.getAlarm()===null){
    await this.db.put('region',r);
    await this.db.setAlarm(Date.now()+1000+regions.indexOf(r)*2000);
   }
   if(summary&&u.searchParams.has('details'))summary.channels=this.db.sql.exec('SELECT * FROM tv ORDER BY id').toArray();
   return json(summary||{region:r,pending:true});
  }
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
   const slug=Object.keys(publishers)[Math.floor(state.cursor/4)%4];
   const live=await publisher({slug,name:slug});
   state.publishers??={};
   state.publishers[slug]={checkedAt:Date.now(),media:!!live&&await plays(live.url)};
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

const listings=[
 {
  "slug": "24",
  "number": "246126",
  "name": "24",
  "feed": "asp:direct-24tv",
  "backup": "vavoo_24%20TV|group:tr"
 },
 {
  "slug": "360",
  "number": "246129",
  "name": "360",
  "feed": "asp:direct-360",
  "backup": "vavoo_360|group:tr"
 },
 {
  "slug": "koza-tv",
  "number": "1493410",
  "name": "Koza Tv",
  "feed": "asp:direct-kozatv",
  "backup": "vavoo_KOZA%20TV|group:tr"
 },
 {
  "slug": "kralpop",
  "number": "1356544",
  "name": "KralPop",
  "backup": "vavoo_KRAL%20POP%20HD%2B|group:tr"
 },
 {
  "slug": "trt-diyanet-cocuk",
  "number": "1029250",
  "name": "TRT Diyanet Çocuk",
  "feed": "asp:direct-trtdiyanetcocuk",
  "backup": "vavoo_TRT%20DIYANET%20COCUK|group:tr"
 },
 {
  "slug": "lider-haber",
  "number": "1029226",
  "name": "Lider Haber",
  "backup": "vavoo_LIDER%20HABER|group:tr"
 },
 {
  "slug": "diyanet-tv",
  "number": "1029196",
  "name": "Diyanet TV",
  "feed": "asp:direct-diyanettv",
  "backup": "vavoo_DIYANET%20TV|group:tr"
 },
 {
  "slug": "ht-spor",
  "number": "394506",
  "name": "HT Spor",
  "backup": "vavoo_HT%20SPOR%20HD|group:tr",
  "feed": "asp:direct-htspor"
 },
 {
  "slug": "cnbc-e",
  "number": "343791",
  "name": "CNBC-E",
  "feed": "asp:direct-cnbce"
 },
 {
  "slug": "ekol-tv",
  "number": "246255",
  "name": "Ekol TV",
  "backup": "vavoo_EKOL%20TV|group:tr"
 },
 {
  "slug": "tarih-tv",
  "number": "246246",
  "name": "Tarih Tv",
  "backup": "vavoo_TARIH%20TV|group:tr"
 },
 {
  "slug": "tv-264",
  "number": "246243",
  "name": "TV 264",
  "feed": "asp:direct-tv264",
  "backup": "vavoo_TV%20264|group:tr"
 },
 {
  "slug": "szc-tv",
  "number": "246240",
  "name": "SZC TV",
  "backup": "vavoo_SZC|group:tr"
 },
 {
  "slug": "flash-tv",
  "number": "246237",
  "name": "Flash Tv",
  "backup": "vavoo_FLASH%20TV%20HD|group:tr"
 },
 {
  "slug": "luys-tv",
  "number": "246234",
  "name": "Luys TV",
  "feed": "asp:direct-luystv",
  "backup": "vavoo_LUYS%20TV|group:tr"
 },
 {
  "slug": "disney-junior",
  "number": "246222",
  "name": "Disney Junior",
  "backup": "vavoo_DISNEY%20JR%20HD|group:tr"
 },
 {
  "slug": "love-nature",
  "number": "246189",
  "name": "Love Nature",
  "backup": "vavoo_LOVE%20NATURE%20HD|group:tr"
 },
 {
  "slug": "fx",
  "number": "246186",
  "name": "FX",
  "backup": "vavoo_FX|group:tr"
 },
 {
  "slug": "national-geographic-wild",
  "number": "246183",
  "name": "National Geographic WILD",
  "backup": "vavoo_NAT%20GEO%20WILD|group:tr"
 },
 {
  "slug": "national-geographic",
  "number": "246180",
  "name": "National Geographic",
  "backup": "vavoo_NATIONAL%20GEOGRAPHIC%20HD%2B|group:tr"
 },
 {
  "slug": "trt-spor-yildiz",
  "number": "246177",
  "name": "Trt Spor Yıldız",
  "backup": "vavoo_TRT%20SPOR%20YILDIZ|group:tr",
  "feed": "asp:direct-trtspor2"
 },
 {
  "slug": "tv-100",
  "number": "246174",
  "name": "TV 100",
  "backup": "vavoo_TV%20100|group:tr"
 },
 {
  "slug": "spor-smart-2",
  "number": "246171",
  "name": "Spor Smart 2",
  "backup": "vavoo_SPOR%20SMART%202|group:tr"
 },
 {
  "slug": "showmax",
  "number": "246165",
  "name": "ShowMax",
  "backup": "vavoo_SHOW%20MAX|group:tr"
 },
 {
  "slug": "cartoon-network",
  "number": "246162",
  "name": "Cartoon Network",
  "backup": "vavoo_CARTOON%20NETWORK|group:tr"
 },
 {
  "slug": "tv-8-5",
  "number": "246159",
  "name": "TV 8,5",
  "backup": "vavoo_TV%208.5%20HD|group:tr"
 },
 {
  "slug": "trt-belgesel",
  "number": "246156",
  "name": "TRT Belgesel",
  "feed": "asp:direct-trtbelgesel",
  "backup": "vavoo_TRT%20BELGESEL|group:tr"
 },
 {
  "slug": "moviesmart-classic",
  "number": "246150",
  "name": "MovieSmart Classic",
  "backup": "vavoo_MOVIESMART%20CLASSIC|group:tr"
 },
 {
  "slug": "moviesmart-turk",
  "number": "246147",
  "name": "MovieSmart Türk",
  "backup": "vavoo_MOVIESMART%20TURK|group:tr"
 },
 {
  "slug": "haber-global",
  "number": "246144",
  "name": "Haber Global",
  "feed": "asp:direct-haberglobal",
  "backup": "vavoo_HABER%20GLOBAL|group:tr"
 },
 {
  "slug": "bloomberg-ht",
  "number": "246141",
  "name": "Bloomberg HT",
  "backup": "vavoo_BLOOMBERG%20HT%20HD|group:tr"
 },
 {
  "slug": "kanal-7",
  "number": "246138",
  "name": "Kanal 7",
  "feed": "asp:direct-kanal7",
  "backup": "vavoo_KANAL%207|group:tr"
 },
 {
  "slug": "a-spor",
  "number": "246135",
  "name": "A Spor",
  "backup": "vavoo_A%20SPOR|group:tr"
 },
 {
  "slug": "tv8",
  "number": "246132",
  "name": "TV8",
  "feed": "asp:direct-tv8",
  "backup": "vavoo_TV%208|group:tr"
 },
 {
  "slug": "a-haber",
  "number": "246123",
  "name": "A Haber",
  "feed": "asp:direct-ahaber",
  "backup": "vavoo_A%20HABER|group:tr"
 },
 {
  "slug": "ntv",
  "number": "246120",
  "name": "NTV",
  "backup": "vavoo_NTV|group:tr"
 },
 {
  "slug": "a-news-hd",
  "number": "246117",
  "name": "A News HD",
  "backup": "vavoo_A%20NEWS%20HD|group:tr"
 },
 {
  "slug": "power-tv",
  "number": "246114",
  "name": "Power TV",
  "backup": "vavoo_POWER%20TV|group:tr"
 },
 {
  "slug": "power-turk",
  "number": "246111",
  "name": "Power Türk",
  "backup": "vavoo_POWER%20TURK%20HD|group:tr"
 },
 {
  "slug": "tay-tv",
  "number": "246108",
  "name": "TAY TV",
  "backup": "vavoo_TAY%20TV|group:tr"
 },
 {
  "slug": "beyaz-tv",
  "number": "246105",
  "name": "Beyaz TV",
  "feed": "asp:direct-beyaztv",
  "backup": "vavoo_BEYAZ%20TV|group:tr"
 },
 {
  "slug": "ulusal-tv",
  "number": "246099",
  "name": "Ulusal TV",
  "backup": "vavoo_ULUSAL%20KANAL|group:tr"
 },
 {
  "slug": "halk-tv",
  "number": "246096",
  "name": "Halk TV",
  "feed": "asp:direct-halktv",
  "backup": "vavoo_HALK%20TV|group:tr"
 },
 {
  "slug": "dream-tv",
  "number": "246093",
  "name": "Dream TV",
  "backup": "vavoo_DREAM%20TV|group:tr"
 },
 {
  "slug": "tv-net",
  "number": "246090",
  "name": "TV Net",
  "feed": "asp:direct-tvnet",
  "backup": "vavoo_TV%20NET|group:tr"
 },
 {
  "slug": "ulke-tv",
  "number": "246087",
  "name": "Ülke TV",
  "backup": "vavoo_%C3%9CLKE%20TV|group:tr"
 },
 {
  "slug": "trt-el-arabiya",
  "number": "246084",
  "name": "TRT El Arabiya",
  "feed": "asp:direct-trtarabi"
 },
 {
  "slug": "cartoonito",
  "number": "246081",
  "name": "Cartoonito",
  "backup": "vavoo_CARTOONITO|group:tr"
 },
 {
  "slug": "a-para",
  "number": "246078",
  "name": "A Para",
  "feed": "asp:direct-apara",
  "backup": "vavoo_A%20PARA|group:tr"
 },
 {
  "slug": "a2",
  "number": "246072",
  "name": "a2",
  "feed": "asp:direct-a2tv"
 },
 {
  "slug": "tlc",
  "number": "246069",
  "name": "TLC"
 },
 {
  "slug": "tgrt-haber",
  "number": "246066",
  "name": "TGRT Haber",
  "feed": "asp:direct-tgrthaber",
  "backup": "vavoo_TGRT%20HABER|group:tr"
 },
 {
  "slug": "minika-go",
  "number": "246063",
  "name": "Minika GO",
  "feed": "asp:direct-minikago",
  "backup": "vavoo_MINIKA%20GO|group:tr"
 },
 {
  "slug": "minika-cocuk",
  "number": "246060",
  "name": "Minika Çocuk",
  "feed": "asp:direct-minikacocuk",
  "backup": "vavoo_MINIKA%20COCUK|group:tr"
 },
 {
  "slug": "fb-tv",
  "number": "246057",
  "name": "FB TV",
  "backup": "vavoo_FB%20TV|group:tr"
 },
 {
  "slug": "viasat-history",
  "number": "246054",
  "name": "Viasat History",
  "backup": "vavoo_VIASAT%20HISTORY%20HD%2B|group:tr"
 },
 {
  "slug": "trt-muzik",
  "number": "246048",
  "name": "TRT Müzik",
  "feed": "asp:direct-trtmuzik",
  "backup": "vavoo_TRT%20MUZIK|group:tr"
 },
 {
  "slug": "trt-kurdi",
  "number": "246045",
  "name": "TRT Kurdi",
  "feed": "asp:direct-trtkurdi"
 },
 {
  "slug": "akit",
  "number": "246042",
  "name": "Akit",
  "backup": "vavoo_AKIT%20TV|group:tr"
 },
 {
  "slug": "trt-2",
  "number": "246039",
  "name": "TRT 2",
  "feed": "asp:direct-trt2",
  "backup": "vavoo_TRT%202|group:tr"
 },
 {
  "slug": "trt-cocuk",
  "number": "246036",
  "name": "TRT Çocuk",
  "feed": "asp:direct-trtcocuk",
  "backup": "vavoo_TRT%20COCUK|group:tr"
 },
 {
  "slug": "dream-turk",
  "number": "246033",
  "name": "Dream Türk",
  "feed": "asp:direct-dreamturk",
  "backup": "vavoo_DREAM%20TURK|group:tr"
 },
 {
  "slug": "atv",
  "number": "246030",
  "name": "ATV",
  "backup": "vavoo_ATV|group:tr"
 },
 {
  "slug": "haber-turk",
  "number": "246027",
  "name": "Haber Türk",
  "feed": "asp:direct-haberturktv",
  "backup": "vavoo_HABERTURK|group:tr"
 },
 {
  "slug": "trt-haber",
  "number": "246024",
  "name": "TRT Haber",
  "feed": "asp:direct-trthaber",
  "backup": "vavoo_TRT%20HABER|group:tr"
 },
 {
  "slug": "trt-world",
  "number": "246021",
  "name": "TRT World",
  "feed": "asp:direct-trtworld",
  "backup": "vavoo_TRT%20WORLD|group:tr"
 },
 {
  "slug": "dizismart-max",
  "number": "246015",
  "name": "DiziSmart Max",
  "backup": "vavoo_DIZISMART%20MAX|group:tr"
 },
 {
  "slug": "cocuk-smart",
  "number": "246012",
  "name": "Çocuk Smart",
  "backup": "vavoo_%C3%87OCUK%20SMART|group:tr"
 },
 {
  "slug": "sports-tv",
  "number": "246006",
  "name": "Sports TV",
  "backup": "vavoo_SPORTS%20TV|group:tr"
 },
 {
  "slug": "spor-smart",
  "number": "246003",
  "name": "Spor Smart",
  "backup": "vavoo_SPOR%20SMART|group:tr"
 },
 {
  "slug": "da-vinci-learning",
  "number": "246000",
  "name": "Da Vinci Learning",
  "backup": "vavoo_DA%20VINCI|group:tr"
 },
 {
  "slug": "now",
  "number": "245997",
  "name": "NOW",
  "backup": "vavoo_NOW|group:tr"
 },
 {
  "slug": "star",
  "number": "245994",
  "name": "STAR",
  "backup": "vavoo_STAR%20TV|group:tr"
 },
 {
  "slug": "tv2",
  "number": "245991",
  "name": "TV2",
  "feed": "asp:direct-teve2",
  "backup": "vavoo_TEVE%202|group:tr"
 },
 {
  "slug": "fashion-tv",
  "number": "245982",
  "name": "Fashion TV",
  "backup": "vavoo_FASHION%20TV|group:tr"
 },
 {
  "slug": "eurosport-2",
  "number": "245979",
  "name": "Eurosport 2",
  "backup": "vavoo_EUROSPORT%202|group:tr"
 },
 {
  "slug": "bbc-earth",
  "number": "245967",
  "name": "BBC Earth",
  "backup": "vavoo_BBC%20EARTH|group:tr"
 },
 {
  "slug": "discovery-channel",
  "number": "245964",
  "name": "Discovery Channel",
  "backup": "vavoo_DISCOVERY%20CHANNEL%20HD%2B|group:tr"
 },
 {
  "slug": "dmax",
  "number": "245961",
  "name": "DMAX"
 },
 {
  "slug": "eurosport-1",
  "number": "245958",
  "name": "Eurosport 1",
  "backup": "vavoo_EUROSPORT%201|group:tr"
 },
 {
  "slug": "discovery-id",
  "number": "245955",
  "name": "Discovery ID",
  "backup": "vavoo_DISCOVERY%20ID|group:tr"
 },
 {
  "slug": "baby-tv",
  "number": "245952",
  "name": "Baby TV",
  "backup": "vavoo_BABY%20TV|group:tr"
 },
 {
  "slug": "show-tv",
  "number": "245949",
  "name": "Show TV",
  "feed": "asp:direct-showtv",
  "backup": "vavoo_SHOW%20TV|group:tr"
 },
 {
  "slug": "trt-spor",
  "number": "245946",
  "name": "TRT Spor",
  "feed": "asp:direct-trtspor",
  "backup": "vavoo_TRT%20SPOR|group:tr"
 },
 {
  "slug": "trt-1",
  "number": "245943",
  "name": "TRT 1",
  "feed": "asp:direct-trt1",
  "backup": "vavoo_TRT%201|group:tr"
 },
 {
  "slug": "cnn-turk",
  "number": "245940",
  "name": "CNN Türk",
  "backup": "vavoo_CNN%20TURK|group:tr"
 },
 {
  "slug": "kanal-d",
  "number": "245931",
  "name": "Kanal D",
  "feed": "asp:direct-kanald",
  "backup": "vavoo_KANAL%20D|group:tr"
 },
 {
  "slug": "bbc-first",
  "number": "1314412",
  "name": "BBC FIRST (NL)",
  "backup": "vavoo_BBC%20FIRST|group:nl",
  "trial": true
 },
 {
  "slug": "rt-international",
  "number": "1029235",
  "name": "RT International",
  "feed": "asp:direct-rt-international"
 },
 {
  "slug": "gzt-tv",
  "number": "1029208",
  "name": "GZT TV",
  "feed": "asp:direct-gzt-tv"
 },
 {
  "slug": "cgtn-documentary",
  "number": "1029199",
  "name": "CGTN Documentary",
  "feed": "asp:direct-cgtn-documentary"
 },
 {
  "slug": "on6-tv",
  "number": "394509",
  "name": "ON6 TV",
  "backup": "vavoo_ON%206|group:tr",
  "trial": true
 },
 {
  "slug": "moonbug",
  "number": "246249",
  "name": "Moonbug (AR)",
  "backup": "vavoo_MOONBUG|group:ar",
  "trial": true
 },
 {
  "slug": "sinema-tv-2",
  "number": "246225",
  "name": "Sinema TV 2",
  "backup": "vavoo_4K%20TR%3A%20S%20NEMA%20TV%202%20HD|group:tr",
  "trial": true
 },
 {
  "slug": "sinema-tv-1002",
  "number": "246219",
  "name": "Sinema TV 1002",
  "backup": "vavoo_4K%20TR%3A%20S%20NEMA%201002%20HD|group:tr",
  "trial": true
 },
 {
  "slug": "sinema-tv-1001",
  "number": "246216",
  "name": "Sinema TV 1001",
  "backup": "vavoo_4K%20TR%3A%20S%20NEMA%20TV%201001%20HD|group:tr",
  "trial": true
 },
 {
  "slug": "sinema-tv-comedy",
  "number": "246210",
  "name": "Sinema TV Comedy",
  "backup": "vavoo_4K%20TR%3A%20S%20NEMA%20KOMED%20HD|group:tr",
  "trial": true
 },
 {
  "slug": "sinema-tv-aile-2",
  "number": "246207",
  "name": "Sinema TV Aile 2",
  "backup": "vavoo_4K%20TR%3A%20S%20NEMA%20A%20LE%202%20HD|group:tr",
  "trial": true
 },
 {
  "slug": "sinema-tv-aile",
  "number": "246204",
  "name": "Sinema TV Aile",
  "backup": "vavoo_4K%20TR%3A%20S%20NEMA%20A%20LE%20HD|group:tr",
  "trial": true
 },
 {
  "slug": "sinema-tv-aksiyon",
  "number": "246201",
  "name": "Sinema TV Aksiyon",
  "backup": "vavoo_4K%20TR%3A%20S%20NEMA%20TV%20AKS%20YON%20HD|group:tr",
  "trial": true
 },
 {
  "slug": "sinema-tv-aksiyon-2",
  "number": "246198",
  "name": "Sinema TV Aksiyon 2",
  "backup": "vavoo_4K%20TR%3A%20S%20NEMA%20AKS%20YON%202%20HD|group:tr",
  "trial": true
 },
 {
  "slug": "sinema-tv",
  "number": "246195",
  "name": "Sinema TV",
  "backup": "vavoo_4K%20TR%3A%20S%20NEMA%20TV%20HD|group:tr",
  "trial": true
 },
 {
  "slug": "nhk-ingilizce",
  "number": "246153",
  "name": "NHK (İngilizce) (UK)",
  "backup": "vavoo_NHK%20WORLD%20HD|group:uk",
  "trial": true
 },
 {
  "slug": "cnn-international",
  "number": "245973",
  "name": "CNN International (UK)",
  "backup": "vavoo_CNN|group:uk",
  "trial": true
 },
 {
  "slug": "bbc-world-news",
  "number": "245970",
  "name": "BBC World News (UK)",
  "backup": "vavoo_BBC%20WORLD%20NEWS|group:uk",
  "trial": true
 }
];

const publishers={
 'ht-spor':['https://www.htspor.com/canli-yayin','https://ciner.daioncdn.net/ht-spor/ht-spor.m3u8'],
 dmax:['https://www.dmax.com.tr/canli-izle','https://dogus.daioncdn.net/dmax/dmax.m3u8'],
 tlc:['https://www.tlctv.com.tr/canli-izle','https://dogus.daioncdn.net/tlc/tlc.m3u8'],
 showmax:['https://www.showmax.com.tr/canli-yayin','https://ciner-live.ercdn.net/showmax/playlist.m3u8']
};
async function publisher(d){
 const item=publishers[d?.slug];
 if(!item)return null;
 const [page,base]=item;
 try{
  const html=decode(await readPart(page,600000)).replaceAll('\\/','/').replaceAll('&amp;','&');
  const url=html.match(/https:\/\/[\w.-]+\/[\w./-]+\.m3u8(?:\?[\w=&;%-]+)?/g)?.find(x=>x.startsWith(base+'?'));
  if(url)return {name:'Direkt • Yayıncı',title:d.name,url,behaviorHints:{isLive:true}};
 }catch{}
 return null;
}

const dsMenu={type:'tv',id:'dsmart-go',name:'D-Smart • Nuvio',extra:[{name:'search'},{name:'skip'}]};
manifest.catalogs.push(dsMenu);
tvvoo.catalogs.push(dsMenu);
const byId=new Map(direct.map(c=>[c.id,c]));
const byBackup=new Map(direct.filter(c=>c.backup).map(c=>[c.backup,c]));
const dsByKey=new Map();
const dsByBackup=new Map();
for(const d of listings){
 dsByKey.set(d.slug,d);
 if(d.backup)dsByBackup.set(d.backup,d);
 if(d.feed)dsByKey.set(d.feed,d);
}

const groups=[
 {
  "name": "beIN SPORTS 1",
  "backup": "vavoo_BEIN%20SPORTS%201|group:tr",
  "poster": "https://raw.githubusercontent.com/qwertyuiop8899/logo/main/generated-covers-world/portrait/bein-sports-1.jpg"
 },
 {
  "name": "beIN SPORTS 2",
  "backup": "vavoo_BEIN%20SPORTS%202|group:tr",
  "poster": "https://raw.githubusercontent.com/qwertyuiop8899/logo/main/generated-covers-world/portrait/bein-sports-2.jpg"
 },
 {
  "name": "beIN SPORTS 3",
  "backup": "vavoo_BEIN%20SPORTS%203|group:tr",
  "poster": "https://raw.githubusercontent.com/qwertyuiop8899/logo/main/generated-covers-world/portrait/bein-sports-3.jpg"
 },
 {
  "name": "beIN SPORTS 4",
  "backup": "vavoo_BEIN%20SPORTS%204|group:tr",
  "poster": "https://raw.githubusercontent.com/qwertyuiop8899/logo/main/generated-covers-world/portrait/bein-sports-4.jpg"
 },
 {
  "name": "beIN SPORTS 5",
  "backup": "vavoo_BEIN%20SPORTS%205|group:tr",
  "poster": "https://raw.githubusercontent.com/qwertyuiop8899/logo/main/generated-covers-world/portrait/bein-sports-5.jpg"
 },
 {
  "name": "beIN SPORTS HABER",
  "backup": "vavoo_BEIN%20SPORTS%20HABER|group:tr",
  "poster": "https://raw.githubusercontent.com/qwertyuiop8899/logo/main/generated-covers-world/portrait/bein-sports-haber.jpg"
 },
 {
  "name": "beIN SPORTS MAX 1",
  "backup": "vavoo_BEIN%20SPORTS%20MAX%201|group:tr",
  "poster": "https://raw.githubusercontent.com/qwertyuiop8899/logo/main/generated-covers-world/portrait/bein-sports-max-1.jpg"
 },
 {
  "name": "beIN SPORTS MAX 2",
  "backup": "vavoo_BEIN%20SPORTS%20MAX%202|group:tr",
  "poster": "https://raw.githubusercontent.com/qwertyuiop8899/logo/main/generated-covers-world/portrait/bein-sports-max-2.jpg"
 },
 {
  "name": "A SPOR",
  "backup": "vavoo_A%20SPOR|group:tr",
  "poster": "https://raw.githubusercontent.com/qwertyuiop8899/logo/main/generated-covers-world/portrait/a-spor.jpg"
 },
 {
  "name": "beIN BOX OFFICE 1",
  "backup": "vavoo_BEIN%20BOX%20OFFICE%201|group:tr",
  "poster": "https://raw.githubusercontent.com/qwertyuiop8899/logo/main/generated-covers-world/portrait/bein-box-office-1.jpg"
 },
 {
  "name": "beIN BOX OFFICE 2",
  "backup": "vavoo_BEIN%20BOX%20OFFICE%202|group:tr",
  "poster": "https://raw.githubusercontent.com/qwertyuiop8899/logo/main/generated-covers-world/portrait/bein-box-office-2.jpg"
 },
 {
  "name": "beIN GURME",
  "backup": "vavoo_BEIN%20GURME%20HD|group:tr",
  "poster": "https://raw.githubusercontent.com/qwertyuiop8899/logo/main/generated-covers-world/portrait/bein-gurme-hd.jpg"
 },
 {
  "name": "beIN IZ",
  "backup": "vavoo_BEIN%20IZ|group:tr",
  "poster": "https://raw.githubusercontent.com/qwertyuiop8899/logo/main/generated-covers-world/portrait/bein-iz.jpg"
 },
 {
  "name": "beIN MOVIES ACTION",
  "backup": "vavoo_BEIN%20MOVIES%20ACTION|group:tr",
  "poster": "https://raw.githubusercontent.com/qwertyuiop8899/logo/main/generated-covers-world/portrait/bein-movies-action.jpg"
 },
 {
  "name": "beIN MOVIES ACTION 2",
  "backup": "vavoo_BEIN%20MOVIES%20ACTION%202|group:tr",
  "poster": "https://raw.githubusercontent.com/qwertyuiop8899/logo/main/generated-covers-world/portrait/bein-movies-action-2.jpg"
 },
 {
  "name": "beIN MOVIES PREMIERE",
  "backup": "vavoo_BEIN%20MOVIES%20PREMIERE|group:tr",
  "poster": "https://raw.githubusercontent.com/qwertyuiop8899/logo/main/generated-covers-world/portrait/bein-movies-premiere.jpg"
 },
 {
  "name": "beIN MOVIES PREMIERE 2",
  "backup": "vavoo_BEIN%20MOVIES%20PREMIERE%202|group:tr",
  "poster": "https://raw.githubusercontent.com/qwertyuiop8899/logo/main/generated-covers-world/portrait/bein-movies-premiere-2.jpg"
 },
 {
  "name": "beIN MOVIES STARS",
  "backup": "vavoo_BEIN%20MOVIES%20STARS|group:tr",
  "poster": "https://raw.githubusercontent.com/qwertyuiop8899/logo/main/generated-covers-world/portrait/bein-movies-stars.jpg"
 },
 {
  "name": "beIN MOVIES TURK",
  "backup": "vavoo_BEIN%20MOVIES%20TURK|group:tr",
  "poster": "https://raw.githubusercontent.com/qwertyuiop8899/logo/main/generated-covers-world/portrait/bein-movies-turk.jpg"
 },
 {
  "name": "beIN SERIES 1",
  "backup": "vavoo_BEIN%20SERIES%201|group:tr",
  "poster": "https://raw.githubusercontent.com/qwertyuiop8899/logo/main/generated-covers-world/portrait/series1.jpg"
 },
 {
  "name": "beIN SERIES 2",
  "backup": "vavoo_BEIN%20SERIES%202|group:tr",
  "poster": "https://raw.githubusercontent.com/qwertyuiop8899/logo/main/generated-covers-world/portrait/series2.jpg"
 },
 {
  "name": "beIN SERIES 3",
  "backup": "vavoo_BEIN%20SERIES%203|group:tr",
  "poster": "https://raw.githubusercontent.com/qwertyuiop8899/logo/main/generated-covers-world/portrait/bein.jpg"
 },
 {
  "name": "beIN SERIES 4",
  "backup": "vavoo_BEIN%20SERIES%204|group:tr",
  "poster": "https://raw.githubusercontent.com/qwertyuiop8899/logo/main/generated-covers-world/portrait/bein.jpg"
 },
 {
  "name": "beIN SERIES DRAMA",
  "backup": "vavoo_BEIN%20SERIES%20DRAMA|group:tr",
  "poster": "https://raw.githubusercontent.com/qwertyuiop8899/logo/main/generated-covers-world/portrait/bein-series-drama.jpg"
 },
 {
  "name": "EKOL SPOR",
  "backup": "vavoo_EKOL%20SPOR%20HD|group:tr",
  "poster": "https://placehold.co/600x900/12052b/00FFD1.png?font=montserrat&text=EKOL%5CnSPOR%5CnHD"
 },
 {
  "name": "EUROSPORT 1",
  "backup": "vavoo_EUROSPORT%201|group:tr",
  "poster": "https://raw.githubusercontent.com/qwertyuiop8899/logo/main/generated-covers-world/portrait/eurosport-1.jpg"
 },
 {
  "name": "EUROSPORT 2",
  "backup": "vavoo_EUROSPORT%202|group:tr",
  "poster": "https://raw.githubusercontent.com/qwertyuiop8899/logo/main/generated-covers-world/portrait/eurosport-2.jpg"
 },
 {
  "name": "EXXEN SPORTS 1",
  "backup": "vavoo_EXXEN%20SPORTS%201|group:tr",
  "poster": "https://raw.githubusercontent.com/qwertyuiop8899/logo/main/generated-covers-world/portrait/nsport.jpg"
 },
 {
  "name": "EXXEN SPORTS 2",
  "backup": "vavoo_EXXEN%20SPORTS%202|group:tr",
  "poster": "https://raw.githubusercontent.com/qwertyuiop8899/logo/main/generated-covers-world/portrait/nsport.jpg"
 },
 {
  "name": "EXXEN TV",
  "backup": "vavoo_EXXEN%20TV|group:tr",
  "poster": "https://placehold.co/600x900/12052b/00FFD1.png?font=montserrat&text=EXXEN%5CnTV"
 },
 {
  "name": "FB TV",
  "backup": "vavoo_FB%20TV|group:tr",
  "poster": "https://placehold.co/600x900/12052b/00FFD1.png?font=montserrat&text=FB%5CnTV"
 },
 {
  "name": "HT SPOR",
  "backup": "vavoo_HT%20SPOR%20HD|group:tr",
  "poster": "https://placehold.co/600x900/12052b/00FFD1.png?font=montserrat&text=HT%5CnSPOR%5CnHD",
  "feed": "asp:direct-htspor"
 },
 {
  "name": "NBA TV",
  "backup": "vavoo_NBA%20TV|group:tr",
  "poster": "https://raw.githubusercontent.com/qwertyuiop8899/logo/main/generated-covers-world/portrait/nba-tv.jpg"
 },
 {
  "name": "S SPORT",
  "backup": "vavoo_S%20SPORT|group:tr",
  "poster": "https://raw.githubusercontent.com/qwertyuiop8899/logo/main/generated-covers-world/portrait/s-sport.jpg"
 },
 {
  "name": "S SPORT 2",
  "backup": "vavoo_S%20SPORT%202|group:tr",
  "poster": "https://raw.githubusercontent.com/qwertyuiop8899/logo/main/generated-covers-world/portrait/s-sport-2.jpg"
 },
 {
  "name": "SPOR SMART",
  "backup": "vavoo_SPOR%20SMART|group:tr",
  "poster": "https://raw.githubusercontent.com/qwertyuiop8899/logo/main/generated-covers-world/portrait/spor-smart.jpg"
 },
 {
  "name": "SPOR SMART 2",
  "backup": "vavoo_SPOR%20SMART%202|group:tr",
  "poster": "https://raw.githubusercontent.com/qwertyuiop8899/logo/main/generated-covers-world/portrait/spor-smart-2.jpg"
 },
 {
  "name": "SPORTS TV",
  "backup": "vavoo_SPORTS%20TV|group:tr",
  "poster": "https://raw.githubusercontent.com/qwertyuiop8899/logo/main/generated-covers-world/portrait/sports-tv.jpg"
 },
 {
  "name": "TABII SPOR",
  "backup": "vavoo_TABII%20SPOR|group:tr",
  "poster": "https://raw.githubusercontent.com/qwertyuiop8899/logo/main/generated-covers-world/portrait/3-hd.jpg"
 },
 {
  "name": "TABII SPOR 1",
  "backup": "vavoo_TABII%20SPOR%201|group:tr",
  "poster": "https://placehold.co/600x900/12052b/00FFD1.png?font=montserrat&text=TABII%5CnSPOR%5Cn1"
 },
 {
  "name": "TABII SPOR 2",
  "backup": "vavoo_TABII%20SPOR%202|group:tr",
  "poster": "https://placehold.co/600x900/12052b/00FFD1.png?font=montserrat&text=TABII%5CnSPOR%5Cn2"
 },
 {
  "name": "TABII SPOR 3",
  "backup": "vavoo_TABII%20SPOR%203|group:tr",
  "poster": "https://raw.githubusercontent.com/qwertyuiop8899/logo/main/generated-covers-world/portrait/3-hd.jpg"
 },
 {
  "name": "TABII SPOR 4",
  "backup": "vavoo_TABII%20SPOR%204|group:tr",
  "poster": "https://placehold.co/600x900/12052b/00FFD1.png?font=montserrat&text=TABII%5CnSPOR%5Cn4"
 },
 {
  "name": "TABII SPOR 5",
  "backup": "vavoo_TABII%20SPOR%205|group:tr",
  "poster": "https://placehold.co/600x900/12052b/00FFD1.png?font=montserrat&text=TABII%5CnSPOR%5Cn5"
 },
 {
  "name": "TABII SPOR 6",
  "backup": "vavoo_TABII%20SPOR%206|group:tr",
  "poster": "https://placehold.co/600x900/12052b/00FFD1.png?font=montserrat&text=TABII%5CnSPOR%5Cn6"
 },
 {
  "name": "TAY TV",
  "backup": "vavoo_TAY%20TV|group:tr",
  "poster": "https://raw.githubusercontent.com/qwertyuiop8899/logo/main/generated-covers-world/portrait/tay-tv.jpg"
 },
 {
  "name": "TIVIBU SPOR",
  "backup": "vavoo_TIVIBU%20SPOR|group:tr",
  "poster": "https://placehold.co/600x900/12052b/00FFD1.png?font=montserrat&text=TIVIBU%5CnSPOR"
 },
 {
  "name": "TIVIBU SPOR 1",
  "backup": "vavoo_TIVIBU%20SPOR%201|group:tr",
  "poster": "https://placehold.co/600x900/12052b/00FFD1.png?font=montserrat&text=TIVIBU%5CnSPOR%5Cn1"
 },
 {
  "name": "TIVIBU SPOR 3",
  "backup": "vavoo_TIVIBU%20SPOR%203|group:tr",
  "poster": "https://placehold.co/600x900/12052b/00FFD1.png?font=montserrat&text=TIVIBU%5CnSPOR%5Cn3"
 },
 {
  "name": "TIVIBU SPOR 4",
  "backup": "vavoo_TIVIBU%20SPOR%204|group:tr",
  "poster": "https://placehold.co/600x900/12052b/00FFD1.png?font=montserrat&text=TIVIBU%5CnSPOR%5Cn4"
 },
 {
  "name": "TIVIBU SPOR 5",
  "backup": "vavoo_TIVIBU%20SPOR%205%20HD|group:tr",
  "poster": "https://placehold.co/600x900/12052b/00FFD1.png?font=montserrat&text=TIVIBU%5CnSPOR%5Cn5%5CnHD"
 },
 {
  "name": "TIVIBU SPOR 2",
  "backup": "vavoo_TIVIBUSPOR%202%20HD|group:tr",
  "poster": "https://placehold.co/600x900/12052b/00FFD1.png?font=montserrat&text=TIVIBUSPOR%5Cn2%5CnHD"
 },
 {
  "name": "TJK TV",
  "backup": "vavoo_TJK%20TV|group:tr",
  "poster": "https://raw.githubusercontent.com/qwertyuiop8899/logo/main/generated-covers-world/portrait/tjk-tv.jpg",
  "feed": "asp:direct-tjktv"
 },
 {
  "name": "TRT SPOR",
  "backup": "vavoo_TRT%20SPOR|group:tr",
  "poster": "https://raw.githubusercontent.com/qwertyuiop8899/logo/main/generated-covers-world/portrait/trt-spor.jpg",
  "feed": "asp:direct-trtspor"
 },
 {
  "name": "TRT SPOR Yıldız",
  "backup": "vavoo_TRT%20SPOR%20YILDIZ|group:tr",
  "poster": "https://raw.githubusercontent.com/qwertyuiop8899/logo/main/generated-covers-world/portrait/trt-spor-yildiz.jpg",
  "feed": "asp:direct-trtspor2"
 },
 {
  "name": "TV 8.5",
  "backup": "vavoo_TV%208.5%20HD|group:tr",
  "poster": "https://raw.githubusercontent.com/qwertyuiop8899/logo/main/generated-covers-world/portrait/tv-8-5.jpg"
 }
];
const basePool=buildPool({direct,listings,groups,publisherSlugs:Object.keys(publishers)});
const poolBaseOptions={direct,listings,groups,publisherSlugs:Object.keys(publishers)};
async function sourceSnapshot(env){
 if(!env?.CHECKS)return {services:[],rows:{},refresh:null};
 try{
  const res=await sourceStore(env).fetch('https://internal/sources/state');
  if(!res.ok)return {services:[],rows:{},refresh:null};
  const data=await res.json();
  if(!data||!Array.isArray(data.services)||!data.rows||typeof data.rows!=='object')return {services:[],rows:{},refresh:null};
  return {services:data.services,rows:data.rows,refresh:data.refresh||null,updated:data.updated||null,version:data.version||0};
 }catch{return {services:[],rows:{},refresh:null}}
}
function mergeServiceState(state,sources){
 const rows={...(state?.rows||{})};
 for(const [key,row] of Object.entries(sources?.rows||{}))if(key.startsWith('svc:')&&!Object.prototype.hasOwnProperty.call(rows,key))rows[key]=row;
 return {...state,rows,serviceRefresh:sources?.refresh||null,serviceUpdated:sources?.updated||null};
}
async function loadContext(env){
 const [monitor,sources]=await Promise.all([snapshot(env),sourceSnapshot(env)]);
 const state=mergeServiceState(monitor,sources);
 const pool=sources.services.length?buildPool({...poolBaseOptions,services:sources.services}):basePool;
 return {monitor,state,pool,sources};
}
const poolGenreNames=new Map(basePool.genres.map(g=>[g.id,g.name]));
const poolMeta=(entry,alt)=>({id:(alt?'vavoo_pool_':'asp:pool:')+entry.key,type:'tv',name:entry.name,...(entry.poster?{poster:entry.poster}:{})});
const poolMenu={type:'tv',id:'asp-pool',name:'ARMAGEDDON • Yayın Havuzu',extra:[{name:'search'},{name:'skip'},{name:'genre',options:basePool.genres.map(g=>g.name)}]};
manifest.catalogs.splice(1,0,poolMenu);
tvvoo.catalogs.unshift(poolMenu);
const sportRows=groups.filter(x=>x.name!=='EXXEN TV'&&(!x.name.startsWith('beIN')||x.name.startsWith('beIN SPORTS')));
const shelves=new Map([
 ['live-sports',['Spor • Tüm kaynaklar',sportRows.sort((a,b)=>Number(!!b.feed)-Number(!!a.feed))]],
 ['live-bein',['beIN • TvVoo',groups.filter(x=>x.name.startsWith('beIN'))]],
 ['live-direct',['Doğrudan • Tüm yayınlar',direct.map(c=>({name:c.name,feed:c.id,poster:c.poster,backup:c.backup}))]]
]);
const unified=new Map();
for(const [key,[name,list]] of shelves){
 const menu={...dsMenu,id:key,name};
 manifest.catalogs.push(menu);
 tvvoo.catalogs.push(menu);
 for(const row of list){
  row.key=row.feed?'direct-'+row.feed.slice('asp:direct-'.length):namesKey(row.name);
  if(row.feed)row.name=byId.get(row.feed).name;
  unified.set(row.key,row);
 }
}
function liveMeta(row,alt){
 const id=(alt?'vavoo_live_':'asp:live:')+row.key;
 return {id,name:row.name,type:'tv',...(row.poster?{poster:row.poster}:{})};
}

function dsMeta(d,alt){
 const c=byId.get(d.feed);
 return {type:'tv',id:(alt?'vavoo_ds_':'asp:ds:')+d.slug,name:d.name+(d.trial?' • Deneme':''),...(c?.poster?{poster:c.poster}:{})};
}
const POOL_FRESH_MS=6*3600*1000;
function directCandidates(entry,state,now){
 if(!entry.lanes.direct.length)return [];
 const row=entry.directId?state?.rows?.[entry.directId]:null;
 const fresh=!!row&&Number.isFinite(row.time)&&now-row.time<=POOL_FRESH_MS;
 if(!fresh||!Array.isArray(row.sources))return entry.lanes.direct.map(s=>({...s,lane:'direct'}));
 const out=row.sources.filter(s=>s&&typeof s.url==='string').map(s=>({
  url:s.url,provider:s.provider||'Bilinmeyen',height:Number(s.height)||inferHeight(s.url),
  lane:s.auto?'discover':'direct',failures:Number(s.failures)||0,
  latencyMs:Number.isFinite(s.check?.latencyMs)?s.check.latencyMs:null,checkedAt:row.time,
 }));
 for(const s of entry.lanes.direct)if(!out.some(x=>x.url===s.url))out.push({...s,lane:'direct'});
 return out;
}
function serviceCandidates(entry,state,now){
 if(!entry.lanes.service.length)return [];
 const {byUrl}=buildStateIndex(state,now);
 return entry.lanes.service.map(s=>{
  const rec=byUrl.get(s.url);
  if(!rec||!rec.fresh)return {...s,lane:'service'};
  return {...s,lane:'service',failures:rec.failures,latencyMs:rec.latencyMs,checkedAt:rec.checkedAt};
 });
}
async function remoteStreams(backups){
 const statuses=[];
 const lists=await Promise.all((backups||[]).map(async backup=>{
  try{
   const res=await fetch(origin+'/stream/tv/'+encodeURIComponent(backup)+'.json',{signal:AbortSignal.timeout(8000),redirect:'manual'});
   if(!res.ok){await res.body?.cancel();statuses.push(String(res.status));return []}
   const data=await res.json();
   const list=Array.isArray(data.streams)?data.streams:[];
   statuses.push(res.status+'-'+list.length);
   return list;
  }catch(e){statuses.push('-'+e.name);return []}
 }));
 return {statuses,streams:lists.flat()};
}
async function resolvePool(entry,env,ctx=null){
 const now=Date.now();
 const context=ctx||await loadContext(env);
 const state=context.state;
 const [first,remote]=await Promise.all([
  entry.lanes.publisher?publisher({slug:entry.lanes.publisher,name:entry.name}):null,
  entry.lanes.tvvoo.length?remoteStreams(entry.lanes.tvvoo):null,
 ]);
 const candidates=directCandidates(entry,state,now);
 candidates.push(...serviceCandidates(entry,state,now));
 if(first)candidates.push({url:first.url,provider:'Yayıncı',height:inferHeight(first.url),lane:'publisher'});
 const statuses=['none'];
 if(remote){
  statuses.length=0;statuses.push(...remote.statuses);
  for(const s of remote.streams){
   if(!s||s.externalUrl||typeof s.url!=='string'||!/^https?:\/\//i.test(s.url))continue;
   candidates.push({url:s.url,provider:s.name||'TvVoo',height:inferHeight(s.url,`${s.title||''} ${s.name||''}`),lane:'tvvoo',stream:s});
  }
 }
 const ranked=rankCandidates(candidates,{now,key:entry.key,rates:providerRates(state,now)});
 const streams=ranked.map(c=>{
  if(c.lane==='tvvoo')return c.stream;
  const provider=c.lane==='publisher'?'Yayıncı':c.provider;
  const prefix=c.lane==='service'?'Servis • ':'Direkt • ';
  const quality=c.height>=240&&!new RegExp(`(^|[^0-9])${c.height}p`,'i').test(provider)?` • ${c.height}p`:'';
  const stream={name:prefix+provider+quality,title:entry.name,url:c.url,behaviorHints:{isLive:true}};
  if(c.lane==='service'&&typeof c.stream?.description==='string'&&c.stream.description)stream.description=c.stream.description;
  return stream;
 });
 const response=json({streams,cacheMaxAge:0,staleRevalidate:0,staleError:0});
 response.headers.set('X-Source-Status',statuses.join(',')||'none');
 return response;
}
async function together(c,remote,d,env){
 const ctx=await loadContext(env);
 const entry=(c?.id&&ctx.pool.byDirectId.get(c.id))||(d?.slug&&ctx.pool.byListingSlug.get(d.slug))||(remote&&ctx.pool.byBackup.get(remote))||null;
 return entry?resolvePool(entry,env,ctx):json({streams:[]});
}
async function combinedRoute(path,env,query=''){
 const alt=path.startsWith('/tvvoo/');
 const p=alt?path.slice(6):path;
 const poolCat=p.match(/^\/catalog\/tv\/asp-pool(?:\/([^/]+))?\.json$/);
 if(poolCat){
  const params=new URLSearchParams(poolCat[1]||String(query).replace(/^\?/,''));
  const skip=Number(params.get('skip')||0);
  if(!Number.isSafeInteger(skip)||skip<0)return json({metas:[]});
  const {pool}=await loadContext(env);
  const entries=selectPool(pool,{search:params.get('search')||'',genre:params.get('genre')||'',skip});
  return json({metas:entries.map(e=>poolMeta(e,alt))});
 }
 const shelf=p.match(/^\/catalog\/tv\/(live-sports|live-bein|live-direct)(?:\/([^/]+))?\.json$/);
 if(shelf){
  const params=new URLSearchParams(shelf[2]||'');
  const q=namesKey(params.get('search')||'');
  return json({metas:shelves.get(shelf[1])[1].filter(x=>namesKey(x.name).includes(q)).slice(Math.max(0,Number(params.get('skip'))||0)).map(x=>liveMeta(x,alt))});
 }
 const cat=p.match(/^\/catalog\/tv\/dsmart-go(?:\/([^/]+))?\.json$/);
 if(cat){
  const pars=new URLSearchParams(cat[1]||'');
  const q=namesKey(pars.get('search')||'');
  return json({metas:listings.filter(d=>d.slug!=='sinema-tv-2'&&namesKey(d.name).includes(q)).slice(Math.max(0,Number(pars.get('skip'))||0)).map(d=>dsMeta(d,alt))});
 }
 const m=p.match(/^\/(stream|meta)\/tv\/([^/]+)\.json$/);
 if(!m)return null;
 let id;
 try{id=decodeURIComponent(m[2])}catch{return json({error:'Invalid ID'},400)}
 const poolKey=id.startsWith('asp:pool:')?id.slice(9):id.startsWith('vavoo_pool_')?id.slice(11):null;
 if(poolKey!==null){
  const ctx=await loadContext(env);
  const entry=ctx.pool.byKey.get(poolKey);
  if(!entry)return json({error:'Not found'},404);
  if(m[1]==='meta')return json({meta:{...poolMeta(entry,id.startsWith('vavoo_pool_')),genres:entry.genres.map(g=>poolGenreNames.get(g)||g),videos:[{id,title:entry.name}]}});
  return resolvePool(entry,env,ctx);
 }
 const prefix=alt?'vavoo_live_':'asp:live:';
 if(id.startsWith(prefix)){
  const row=unified.get(id.slice(prefix.length));
  if(!row)return json({error:'Not found'},404);
  if(m[1]==='meta')return json({meta:{...liveMeta(row,alt),videos:[{id,title:row.name}]}});
  if(!row.feed)return external('/stream/tv/'+encodeURIComponent(row.backup)+'.json');
  return together(byId.get(row.feed),row.backup,dsByKey.get(row.feed),env);
 }
 if(id.startsWith(alt?'vavoo_ds_':'asp:ds:')){
  const d=dsByKey.get(id.slice(alt?9:7));
  if(!d)return m[1]==='stream'?json({streams:[]}):json({error:'Not found'},404);
  if(m[1]==='meta')return json({meta:{...dsMeta(d,alt),videos:[{id,title:d.name}]}});
  if(!d.feed&&d.backup&&!publishers[d.slug])return external('/stream/tv/'+encodeURIComponent(d.backup)+'.json');
  return together(byId.get(d.feed),d.backup,d,env);
 }
 if(m[1]!=='stream')return null;
 const remote=alt?id:id.startsWith('asp:vavoo_')?id.slice(4):null;
 if(!remote)return null;
 const c=byBackup.get(remote),d=dsByBackup.get(remote)||dsByKey.get(c?.id);
 return c||d?together(c,remote,d,env):null;
}

export default {
 async scheduled(event,env){
  const sourceTick=sourceStore(env).fetch('https://internal/sources/tick',{method:'POST'}).then(async res=>{
   if(res.body)await res.body.cancel();
  }).catch(()=>{});
  await Promise.allSettled([...regions.map(r=>regionalStatus(env,r)),sourceTick]);
  const res=await registry(env).fetch('https://internal/check',{method:'POST'});
  if(!res.ok)throw Error('Monitor failed');
  await res.body.cancel();
 },
 async fetch(request,env){

 if(request.method==='OPTIONS')return json({});
 if(request.method!=='GET')return json({error:'Method not allowed'},405);
 const url=new URL(request.url);
 const path=url.pathname;
 if(path==='/tvvoo-status.json'){
  const r=new URL(request.url).searchParams.get('region');
  if(r)return regions.includes(r)?json(await regionalStatus(env,r,true)):json({error:'region'},400);
  const results=await Promise.all(regions.map(r=>regionalStatus(env,r).catch(()=>({region:r,error:'unavailable'}))));
  const state=await snapshot(env);
  return json({publishers:state.publishers,regions:results});
 }
 if(path==='/pool-status.json'){
  const ctx=await loadContext(env);
  const details=new URL(request.url).searchParams.has('details');
  return json(poolStatus(ctx.pool,ctx.state,{details}));
 }
 const merged=await combinedRoute(path,env,url.search);
 if(merged)return merged;
 if(path.startsWith('/tvvoo/')){
  const route=path.slice(6);
  const original=external(route);
  if(original.status===307&&/^\/(catalog|meta)\//.test(route)){
   try{
    const res=await fetch(origin+route,{signal:AbortSignal.timeout(12000),redirect:'manual'});
    if(res.ok){
     const data=await res.json();
     if(data.meta||Array.isArray(data.metas))return json(data);
    }
   }catch{}
  }
  return original;
 }
 if(path==='/channel-status.json'){
  const state=await snapshot(env);
  return json({updated:state.updated||null,channels:direct.map(c=>{
   const r=state.rows[c.id];
   return {id:c.id,name:c.name,checkedAt:r?.time||null,checks:r?.sources.map(s=>({provider:s.provider,failures:s.failures,...s.check})),healthy:r?r.sources.some(s=>s.failures===0):null,backup:!!c.backup};
  })});
 }
 if(path==='/'||path==='/health'){
  const ctx=await loadContext(env);
  const state=ctx.monitor;
  const rows=Object.values(state.rows||{});
  const providerNames=new Set(ctx.pool.channels.flatMap(e=>[...e.lanes.direct,...e.lanes.service].map(s=>s.provider)));
  const serviceProviders=Object.values(ctx.sources.refresh?.providers||{});
  return json({status:'ok',channels:approved.length+direct.length,pool:{channels:ctx.pool.channels.length,providers:providerNames.size},services:{configured:serviceConfig.length,cached:ctx.sources.services.length,ok:serviceProviders.filter(p=>p.ok).length,failed:serviceProviders.filter(p=>!p.ok).length,refreshedAt:ctx.sources.refresh?.refreshedAt||null,checkedAt:ctx.sources.refresh?.checkedAt||null},monitor:!!env?.CHECKS,lastCheck:state.updated||null,checked:rows.length,healthy:rows.filter(r=>r.sources?.some(s=>s.failures===0)).length,backups:direct.filter(c=>c.backup).length});
 }
 if(path==='/manifest.json')return json(manifest);
 const legacy=path.match(/^\/catalog\/tv\/(asp-live|asp-direct)(?:\/([^/]+))?\.json$/);
 if(legacy){
  const params=new URLSearchParams(legacy[2]||'');
  const skip=Number(params.get('skip')||0);
  if(!Number.isSafeInteger(skip)||skip<0)return json({metas:[]});
  const q=(params.get('search')||'').toLocaleLowerCase('tr');
  const local=approved.map(meta).concat(direct.map(c=>({...meta(c),name:c.name,posterShape:'square'})));
  const page=items=>json({metas:items.filter(x=>!q||x.name.toLocaleLowerCase('tr').includes(q)).slice(skip)});
  if(legacy[1]==='asp-direct')return page(direct.map(meta));
  try{
   const res=await fetch(origin+'/catalog/tv/vavoo_tv_tr.json',{signal:AbortSignal.timeout(12000)});
   if(!res.ok)throw Error();
   const {metas}=await res.json();
   const remote=metas.filter(x=>x.id?.startsWith('vavoo_')&&x.id.endsWith('|group:tr')&&!byBackup.has(x.id)).map(x=>({...x,id:'asp:'+x.id}));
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
  return together(feed,feed.backup,dsByKey.get(feed.id),env);
 }
 const c=approved.find(x=>x.id===id);
 if(match[1]==='meta')return c?json({meta:meta(c)}):json({error:'Not found'},404);
 return json({streams:(c?.streams||[]).filter(s=>typeof s.url==='string'&&s.url.startsWith('https://')).map(s=>({url:s.url,name:'ARMAGEDDON LIVE'}))});}
 return json({error:'Not found'},404);
}};

