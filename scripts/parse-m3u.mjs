export function parseM3U(text){
 const result=new Map();let meta=null;
 for(const raw of text.replace(/^\uFEFF/,'').split(/\r?\n/)){
  const line=raw.trim();
  if(line.startsWith('#EXTINF:')){
   const attrs=Object.fromEntries([...line.matchAll(/([\w-]+)="([^"]*)"/g)].map(m=>[m[1],m[2]]));
   const name=line.slice(line.lastIndexOf(',')+1).trim();
   meta={name,channelId:attrs['tvg-id']||null,group:attrs['group-title']||null};continue;
  }
  if(!line||line.startsWith('#')||!meta)continue;
  const current=meta;meta=null;
  let url;try{url=new URL(line);}catch{continue;}
  if(url.protocol!=='https:'||url.username||url.password)continue;
  const key=JSON.stringify([current.channelId||current.name.toLowerCase(),url.href]);
  if(!result.has(key))result.set(key,{...current,url:url.href,approved:false});
 }
 return [...result.values()];
}
