import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
const read=async p=>JSON.parse(await readFile(new URL('../'+p,import.meta.url),'utf8'));
test('manifest contract',async()=>{const m=await read('docs/manifest.json');assert.equal(m.id,'io.armageddon.live');assert.ok(m.resources.includes('stream'));assert.equal(m.catalogs.length,1);assert.equal(m.catalogs[0].id,'asp-pool');});
test('catalog contains only approved entries',async()=>{const c=await read('data/channels.json');const {metas}=await read('docs/catalog/tv/asp-pool.json');assert.ok(Array.isArray(metas));for(const m of metas){assert.ok(c.some(x=>x.id===m.id&&x.approved===true));}assert.equal(new Set(metas.map(m=>m.id)).size,metas.length);});
test('provider registry is an array',async()=>assert.ok(Array.isArray(await read('data/providers.json'))));
