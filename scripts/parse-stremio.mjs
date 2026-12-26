export function parseManifest(input){
 const m=typeof input==='string'?JSON.parse(input):input;
 if(!m||typeof m.id!=='string'||typeof m.name!=='string'||!Array.isArray(m.catalogs))throw Error('Invalid manifest');
 return {id:m.id,name:m.name,version:m.version||null,catalogs:m.catalogs.filter(c=>c&&typeof c.id==='string'&&typeof c.type==='string').map(c=>({id:c.id,type:c.type,name:c.name||c.id})),approved:false};
}
