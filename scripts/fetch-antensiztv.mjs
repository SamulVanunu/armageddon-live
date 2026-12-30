// Refresh the committed Antensiz TV M3U snapshot used as a Worker fallback.
// The Worker's direct playlist host rate-limits Cloudflare egress (HTTP 429),
// so GitHub Actions refreshes this snapshot from the public site page instead.

import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { extractPlaylistUrls } from './services.mjs';

const PAGE_URL = 'https://antensiztv.com.tr/';
const TARGET = fileURLToPath(new URL('../data/antensiztv.m3u', import.meta.url));
const HEADERS = {
  'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126 Safari/537.36',
  Accept: '*/*',
};

async function fetchText(url, maxBytes) {
  const res = await fetch(url, { headers: HEADERS, signal: AbortSignal.timeout(20000) });
  if (!res.ok) throw Error(`http-${res.status} for ${url}`);
  const text = await res.text();
  if (text.length > maxBytes) throw Error(`too-large response from ${url}`);
  return text;
}

const html = await fetchText(PAGE_URL, 1_000_000);
const playlists = extractPlaylistUrls(html);
if (!playlists.length) throw Error('No public HTTPS playlist link found on the Antensiz TV page');

let playlist = '';
let source = '';
for (const url of playlists) {
  try {
    const text = await fetchText(url, 1_000_000);
    if (!/^#EXTM3U\b/i.test(text.replace(/^\uFEFF/, '').trimStart())) continue;
    playlist = text.endsWith('\n') ? text : `${text}\n`;
    source = url;
    break;
  } catch {}
}
if (!playlist) throw Error('Antensiz TV playlists could not be fetched');

const previous = fs.existsSync(TARGET) ? fs.readFileSync(TARGET, 'utf8') : null;
if (previous === playlist) {
  console.log(`Antensiz TV playlist unchanged (${source})`);
} else {
  fs.writeFileSync(TARGET, playlist);
  console.log(`Updated data/antensiztv.m3u from ${source}`);
}
