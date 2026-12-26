import channels from './data/channels.json';
const approved=channels.filter(c=>c.approved===true&&typeof c.rightsEvidence==='string'&&c.rightsEvidence.startsWith('https://')&&/^asp:[a-z0-9-]+$/.test(c.id));
const manifest={id:'io.armageddon.live',version:'0.3.0',name:'ARMAGEDDON LIVE',description:'Türkiye • TvVoo ve yerel kanallar',resources:['catalog','meta','stream'],types:['tv'],idPrefixes:['asp:'],catalogs:[{type:'tv',id:'asp-live',name:'ARMAGEDDON LIVE'}]};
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
export default {async fetch(request){
 if(request.method==='OPTIONS')return json({});
 if(request.method!=='GET')return json({error:'Method not allowed'},405);
 const path=new URL(request.url).pathname;
 if(path.startsWith('/tvvoo/'))return external(path.slice(6));
 if(path==='/'||path==='/health')return json({status:'ok',channels:approved.length});
 if(path==='/manifest.json')return json(manifest);
 const legacy=path.match(/^\/catalog\/tv\/asp-live(?:\/([^/]+))?\.json$/);
 if(legacy){
  const params=new URLSearchParams(legacy[1]||'');
  const skip=Number(params.get('skip')||0);
  if(!Number.isSafeInteger(skip)||skip<0)return json({metas:[]});
  const q=(params.get('search')||'').toLocaleLowerCase('tr');
  const local=approved.map(meta);
  try{
   const res=await fetch(origin+'/catalog/tv/vavoo_tv_tr.json',{signal:AbortSignal.timeout(12000)});
   if(!res.ok)throw Error();
   const {metas}=await res.json();
   const remote=metas.filter(x=>x.id?.startsWith('vavoo_')&&x.id.endsWith('|group:tr')).map(x=>({...x,id:'asp:'+x.id}));
   return json({metas:local.concat(remote).filter(x=>!q||x.name.toLocaleLowerCase('tr').includes(q)).slice(skip)});
  }catch{return local.length?json({metas:local.slice(skip)}):json({error:'Catalog unavailable'},502);}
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
 const c=approved.find(x=>x.id===id);
 if(match[1]==='meta')return c?json({meta:meta(c)}):json({error:'Not found'},404);
 return json({streams:(c?.streams||[]).filter(s=>typeof s.url==='string'&&s.url.startsWith('https://')).map(s=>({url:s.url,name:'ARMAGEDDON LIVE'}))});}
 return json({error:'Not found'},404);
}};
