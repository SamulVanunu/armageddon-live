import {readFile,writeFile} from 'node:fs/promises';
import {parseM3U} from './parse-m3u.mjs';
const [input,output]=process.argv.slice(2);
if(!input||!output) throw Error('Usage: node scripts/collect.mjs input.m3u candidates.json');
const entries=parseM3U(await readFile(input,'utf8'));
await writeFile(output,JSON.stringify(entries,null,2)+'\n',{flag:'wx'});
console.log('Unapproved candidates:',entries.length);
