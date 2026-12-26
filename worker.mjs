import channels from './data/channels.json';
const approved=channels.filter(c=>c.approved===true&&typeof c.rightsEvidence==='string'&&c.rightsEvidence.startsWith('https://')&&/^asp:[a-z0-9-]+$/.test(c.id));
const manifest={id:'io.armageddon.live',version:'0.2.0',name:'ARMAGEDDON LIVE',description:'Authorized live TV catalog',resources:['catalog','meta','stream'],types:['tv'],idPrefixes:['asp:'],catalogs:[{type:'tv',id:'asp-live',name:'ARMAGEDDON LIVE'}]};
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
 if(path==='/catalog/tv/asp-live.json')return json({metas:approved.map(meta)});
 const match=path.match(/^\/(meta|stream)\/tv\/([^/]+)\.json$/);
 if(match){let id;try{id=decodeURIComponent(match[2]);}catch{return json({error:'Invalid ID'},400);}
 const c=approved.find(x=>x.id===id);
 if(match[1]==='meta')return c?json({meta:meta(c)}):json({error:'Not found'},404);
 return json({streams:(c?.streams||[]).filter(s=>typeof s.url==='string'&&s.url.startsWith('https://')).map(s=>({url:s.url,name:'ARMAGEDDON LIVE'}))});}
 return json({error:'Not found'},404);
}};
