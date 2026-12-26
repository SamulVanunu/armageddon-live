import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {parseM3U} from './parse-m3u.mjs';
import {parseJSON} from './parse-json.mjs';
import {parseManifest} from './parse-stremio.mjs';
const providers=JSON.parse(await readFile(new URL('../data/providers.json',import.meta.url),'utf8'));
const candidates=[], errors=[];
for(const p of providers){
 if(p.fetchApproved!==true||typeof p.endpoint!=='string')continue;
 try{
 const u=new URL(p.endpoint);
 if(u.protocol!=='https:'||u.username||u.password)throw Error('Invalid endpoint');
 const response=await fetch(u,{redirect:'error',signal:AbortSignal.timeout(15000)});
 if(!response.ok)throw Error('HTTP '+response.status);
 const reader=response.body.getReader();let size=0;const chunks=[];
 try{while(true){const {done,value}=await reader.read();if(done)break;size+=value.length;if(size>5000000)throw Error('Response too large');chunks.push(value);}}finally{await reader.cancel();}
 const body=Buffer.concat(chunks).toString('utf8');
 const rows=p.format==='m3u'?parseM3U(body):p.format==='json'?parseJSON(body):p.format==='stremio'?[parseManifest(body)]:[];
 for(const row of rows)candidates.push({...row,providerId:p.id,approved:false});
 }catch(e){errors.push({providerId:p.id,error:String(e.message)});}
}
const dir=new URL('../research/',import.meta.url);await mkdir(dir,{recursive:true});
await writeFile(new URL('candidates.json',dir),JSON.stringify({candidates,errors},null,2)+'\n');
console.log('Candidates:',candidates.length,'Errors:',errors.length);
