import {test} from 'node:test';
import assert from 'node:assert/strict';
import {parseM3U} from '../scripts/parse-m3u.mjs';
import {parseJSON} from '../scripts/parse-json.mjs';
import {parseManifest} from '../scripts/parse-stremio.mjs';
test('M3U deduplicates and keeps candidates unapproved',()=>{
 const row='#EXTINF:-1 tvg-id="demo",Demo\nhttps://example.org/live.m3u8\n';
 const a=parseM3U('#EXTM3U\n'+row+row);
 assert.equal(a.length,1);assert.equal(a[0].approved,false);
});
test('JSON rejects insecure and credential URLs',()=>{
 assert.deepEqual(parseJSON([{name:'A',url:'http://example.org'},{name:'B',url:'https://a:b@example.org'}]),[]);
});
test('JSON accepts HTTPS as unapproved',()=>assert.equal(parseJSON([{name:'Demo',url:'https://example.org/live'}])[0].approved,false));
test('manifest extracts TV catalog',()=>assert.equal(parseManifest({id:'demo',name:'Demo',catalogs:[{id:'live',type:'tv'}]}).catalogs[0].type,'tv'));
test('invalid manifest rejected',()=>assert.throws(()=>parseManifest({})));
