export function parseJSON(input){
 const data=typeof input==='string'?JSON.parse(input):input;
 if(!Array.isArray(data))throw Error('Expected channel array');
 const out=new Map();
 for(const c of data){
 if(!c||typeof c.name!=='string'||typeof c.url!=='string')continue;
 let u;try{u=new URL(c.url)}catch{continue}
 if(u.protocol!=='https:'||u.username||u.password)continue;
 const name=c.name.trim();if(!name)continue;
 const id=typeof c.channelId==='string'?c.channelId:null;
 const key=JSON.stringify([id||name.toLowerCase(),u.href]);
 out.set(key,{name,channelId:id,group:typeof c.group==='string'?c.group:null,url:u.href,approved:false});
 }
 return [...out.values()];
}
