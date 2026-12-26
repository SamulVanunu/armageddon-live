import {readFile,mkdir,writeFile} from 'node:fs/promises';
const channels=JSON.parse(await readFile(new URL('../data/channels.json',import.meta.url),'utf8'));
const root=new URL('../docs/',import.meta.url);
const approved=channels.filter(c=>c.approved===true && typeof c.rightsEvidence==='string' && c.rightsEvidence.startsWith('https://') && /^asp:[a-z0-9-]+$/.test(c.id) && typeof c.name==='string' && Array.isArray(c.streams));
if(new Set(approved.map(c=>c.id)).size!==approved.length) throw Error('Duplicate channel ID');
async function emit(path,data){const u=new URL(path,root);await mkdir(new URL('.',u),{recursive:true});await writeFile(u,JSON.stringify(data,null,2)+'\n');}
await emit('manifest.json',{id:'io.armageddon.live',version:'0.1.0',name:'ARMAGEDDON LIVE',description:'Authorized live TV catalog',resources:['catalog','meta','stream'],types:['tv'],idPrefixes:['asp:'],catalogs:[{type:'tv',id:'asp-live',name:'ARMAGEDDON LIVE'}]});
const metas=approved.map(c=>({id:c.id,type:'tv',name:c.name}));
await emit('catalog/tv/asp-live.json',{metas});
for(const c of approved){await emit('meta/tv/'+c.id+'.json',{meta:metas.find(m=>m.id===c.id)});await emit('stream/tv/'+c.id+'.json',{streams:c.streams.filter(s=>typeof s.url==='string'&&s.url.startsWith('https://')).map(s=>({url:s.url,name:'ARMAGEDDON LIVE'}))});}
