// Additional runtime streaming services: normalize public provider catalogs
// into pool channels with trusted HTTPS sources.

import { GENRES, channelStem, cleanChannelName, inferHeight, namesKey } from './pool.mjs';

export { cleanChannelName };

export const SERVICE_DEFAULT_MAX = 3;
export const SERVICE_MAX_BYTES = 4_000_000;

const CATEGORY_GENRE = new Map(Object.entries({
  news: 'haber', haber: 'haber', '24hournews': 'haber',
  sports: 'spor', sport: 'spor', spor: 'spor', sportsnews: 'spor',
  kids: 'cocuk', children: 'cocuk', cocuk: 'cocuk', cartoons: 'cocuk',
  animation: 'cocuk', kidsfamily: 'cocuk',
  movies: 'sinema', movie: 'sinema', series: 'sinema', sinema: 'sinema',
  sinemadizi: 'sinema', moviesseries: 'sinema', dizi: 'sinema', film: 'sinema',
  classic: 'sinema', comedy: 'sinema', crime: 'sinema', crimedrama: 'sinema',
  drama: 'sinema', romance: 'sinema', action: 'sinema', thriller: 'sinema',
  documentary: 'belgesel', documentaries: 'belgesel', belgesel: 'belgesel',
  science: 'belgesel', sciencenature: 'belgesel', nature: 'belgesel', animals: 'belgesel', history: 'belgesel',
  music: 'muzik', muzik: 'muzik', radyo: 'muzik',
  culture: 'kultur', religious: 'kultur', education: 'kultur', educational: 'kultur', lifestyle: 'kultur',
  kultur: 'kultur', kulturdini: 'kultur', dini: 'kultur', egitim: 'kultur',
  cooking: 'kultur', travel: 'kultur', health: 'kultur', faith: 'kultur', faithfamily: 'kultur',
  international: 'uluslararasi', uluslararasi: 'uluslararasi', avrupakktc: 'uluslararasi', world: 'uluslararasi',
  legislative: 'haber', business: 'haber',
  sportsoutdoors: 'spor', outdoor: 'spor', automotorsports: 'spor',
  local: 'genel', general: 'genel', entertainment: 'genel', premium: 'genel', tventertainment: 'genel',
  latino: 'genel', top50: 'genel', yerel: 'genel', ulusal: 'genel', '4ktr': 'genel',
  yerelbolgesel: 'genel',
  sporkanallari: 'spor', haberkanallari: 'haber', sinemakanallari: 'sinema',
  belgeselcocuk: ['belgesel', 'cocuk'], muzikeglence: 'muzik',
  ulusalkanallar: 'genel', yerelkanallar: 'genel', digerkanallar: 'genel',
}));

export function categoryGenres(categories) {
  const wanted = new Set();
  for (const category of Array.isArray(categories) ? categories : [categories]) {
    for (const part of String(category ?? '').split(/[|;,]/)) {
      const text = part.replace(/\([^)]*\)/g, ' ').trim();
      if (!text) continue;
      const mapped = CATEGORY_GENRE.get(namesKey(text));
      for (const id of Array.isArray(mapped) ? mapped : [mapped]) {
        if (id && id !== 'genel') wanted.add(id);
      }
    }
  }
  return GENRES.filter(g => wanted.has(g.id)).map(g => g.id);
}

function isPublicHost(hostname) {
  const host = String(hostname || '').toLowerCase().replace(/\.$/, '');
  if (!host || host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local') || host.endsWith('.internal') || host.endsWith('.home.arpa')) return false;
  if (host.includes(':') || /^\d+(?:\.\d+){3}$/.test(host) || /^\[/.test(host)) return false;
  return host.includes('.');
}

function cleanHttpsUrl(raw) {
  if (typeof raw !== 'string') return null;
  const text = raw.trim();
  if (!text) return null;
  try {
    const u = new URL(text);
    if (u.protocol !== 'https:' || u.username || u.password || u.port || !isPublicHost(u.hostname)) return null;
    u.hash = '';
    return u.href;
  } catch {
    return null;
  }
}

function safeError(e) {
  const message = String(e?.message || '');
  if (/^http-\d+$/.test(message) || ['too-large', 'parse-failed', 'empty', 'invalid-endpoint'].includes(message)) return message;
  if (['TimeoutError', 'AbortError'].includes(e?.name)) return 'timeout';
  return 'fetch-failed';
}

function sortChannels(channels) {
  return channels.map((entry, index) => ({ entry, index })).sort((a, b) =>
    a.entry.name.localeCompare(b.entry.name, 'tr') || a.index - b.index
  ).map(x => x.entry);
}

export function mergeServiceChannels(channels, maxPerChannel = SERVICE_DEFAULT_MAX, preserveOrder = false) {
  const max = Math.max(1, Math.min(20, Number(maxPerChannel) || SERVICE_DEFAULT_MAX));
  const byKey = new Map();
  let order = 0;
  for (const ch of channels || []) {
    if (!ch || typeof ch.key !== 'string' || !ch.key || !Array.isArray(ch.sources)) continue;
    let entry = byKey.get(ch.key);
    if (!entry) {
      entry = { key: ch.key, name: ch.name, poster: ch.poster || null, genres: [], _sources: [] };
      byKey.set(ch.key, entry);
    }
    if (!entry.poster && ch.poster) entry.poster = ch.poster;
    const wanted = new Set([...(entry.genres || []), ...(ch.genres || [])]);
    entry.genres = GENRES.filter(g => wanted.has(g.id) && g.id !== 'genel').map(g => g.id);
    for (const s of ch.sources) {
      const url = cleanHttpsUrl(s?.url);
      if (!url || entry._sources.some(x => x.source.url === url)) continue;
      entry._sources.push({
        order: order++,
        source: {
          url,
          provider: s.provider || 'Servis',
          height: Number(s.height) || inferHeight(url),
          ...(s.stream && typeof s.stream === 'object' ? { stream: s.stream } : {}),
        },
      });
    }
  }
  return [...byKey.values()].filter(entry => entry._sources.length).map(entry => {
    const ordered = preserveOrder
      ? entry._sources.slice()
      : entry._sources.slice().sort((a, b) => b.source.height - a.source.height || a.order - b.order);
    return {
      key: entry.key,
      name: entry.name,
      poster: entry.poster,
      genres: entry.genres,
      sources: ordered.slice(0, max).map(x => x.source),
    };
  });
}

// The categorized VavoTV gist uses ASCII placeholders where Turkish letters
// were dropped ("S NEMA", "CNN T RK"). Repair the common labels for display
// while keeping channelStem aliases for other providers' spellings.
const VAVOTV_NAME_FIXES = new Map(Object.entries({
  'CNN T RK': 'CNN Türk',
  'HABERT RK': 'Habertürk',
  'AK T TV': 'Akit TV',
  'BENG T RK': 'Bengü Türk',
  'BENGU TURK': 'Bengü Türk',
  'BENGUTURK': 'Bengü Türk',
  'DREAM T RK': 'Dream Türk',
  'POWER T RK': 'Power Türk',
  'M N KA GO': 'Minika GO',
  'M N KA OCUK': 'Minika Çocuk',
  'MINIKA COCUK': 'Minika Çocuk',
  'TRT M Z K': 'TRT Müzik',
  'TRT OCUK': 'TRT Çocuk',
  'TRT COCUK': 'TRT Çocuk',
  'TRT DIYANET COCUK': 'TRT Diyanet Çocuk',
  'TRT T RK': 'TRT Türk',
  'TRT KURD': 'TRT Kurdi',
  'AFYON T RK TV': 'Afyon Türk TV',
  'KAYSERI OLAY T RK TV': 'Kayseri Olay Türk TV',
  'D Ğ N TV': 'Düğün TV',
  'ESK EH R KANAL 26': 'Eskişehir Kanal 26',
  'AKSU TV K MARAS': 'Aksu TV Kahramanmaraş',
  'S ZC SZC TV': 'Sözcü TV',
  'SMART COCUK': 'Smart Çocuk',
  'COCUK 1': 'Çocuk 1',
  'COCUK 2': 'Çocuk 2',
  'COCUK 3': 'Çocuk 3',
  'S NEMA 1002': 'Sinema 1002',
  'S NEMA A LE': 'Sinema Aile',
  'S NEMA A LE 2': 'Sinema Aile 2',
  'S NEMA AKS YON 2': 'Sinema Aksiyon 2',
  'S NEMA KOMED': 'Sinema Komedi',
  'S NEMA TV': 'Sinema TV',
  'S NEMA TV 1001': 'Sinema TV 1001',
  'S NEMA TV 2': 'Sinema TV 2',
  'S NEMA TV AKS YON': 'Sinema TV Aksiyon',
  'S NEMA YERL': 'Sinema Yerli',
  'S NEMA YERL 2': 'Sinema Yerli 2',
  'SHOW T RK EUROPA': 'Show Türk Europa',
  'M TÜRK TV': 'M Türk TV',
  'SURELER VE T RKCE MEALI': 'Sureler ve Türkçe Meali',
  'BEST FM T RK E POP': 'Best FM',
  'KRAL POP RADYO T RK E POP': 'Kral Pop Radyo',
  'POWER T RK T RK E POP': 'Power Türk',
  'RETRO T RK T RK E KLASIK': 'Retro Türk',
  'S PER FM T RK E POP': 'Süper FM',
  'SHOW RADYO T RK E POP': 'Show Radyo',
  'T RK E POP': 'Türkiye Pop',
  'X NOSTALJI T RK E KLASIK': 'X Nostalji',
  'NUMBER ONE FM YABANCI M ZIK BURDA': 'Number One FM Yabancı',
  'PAL STATION YABANCI M ZIK': 'Pal Station',
  'POWER FM YABANCI M ZIK': 'Power FM',
}));

function repairVavotvName(name) {
  const fixed = VAVOTV_NAME_FIXES.get(name.toLocaleUpperCase('tr')) || name;
  return fixed
    .replace(/^CINEVERSE B L MKURGU\b/i, 'Cineverse Bilimkurgu')
    .replace(/^CINEVERSE V ZYON\b/i, 'Cineverse Vizyon')
    .replace(/^CINEVERSE AKS YON\b/i, 'Cineverse Aksiyon');
}

export function parseM3UChannels(text, service) {
  const rows = [];
  const excluded = new Set((Array.isArray(service?.excludeHosts) ? service.excludeHosts : []).map(h => String(h).toLowerCase()));
  const excludedNames = new Set((Array.isArray(service?.excludeNames) ? service.excludeNames : []).map(n => channelStem(n)));
  const namePrefixes = (Array.isArray(service?.stripNamePrefixes) ? service.stripNamePrefixes : []).map(p => String(p).toLowerCase());
  const upgradeHttp = service?.upgradeHttp === true;
  const isExcludedHost = host => {
    const name = String(host || '').toLowerCase();
    for (const blocked of excluded) if (name === blocked || name.endsWith('.' + blocked)) return true;
    return false;
  };
  const sourceUrl = raw => {
    let text = typeof raw === 'string' ? raw.trim() : '';
    if (upgradeHttp && /^http:\/\//i.test(text)) text = 'https://' + text.slice(7);
    const url = cleanHttpsUrl(text);
    if (!url) return null;
    try { if (isExcludedHost(new URL(url).hostname)) return null; } catch { return null; }
    return url;
  };
  let current = null;
  for (const raw of String(text || '').replace(/^\uFEFF/, '').split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) continue;
    if (line.startsWith('#EXTINF:')) {
      const attrs = Object.fromEntries([...line.matchAll(/([\w-]+)="([^"]*)"/g)].map(m => [m[1], m[2]]));
      const title = line.slice(line.lastIndexOf(',') + 1).trim();
      const rawName = title || attrs['tvg-name'] || '';
      let displayName = rawName;
      for (const prefix of namePrefixes) {
        if (displayName.toLowerCase().startsWith(prefix)) displayName = displayName.slice(prefix.length).trim();
      }
      const cleanedName = cleanChannelName(displayName);
      const name = service?.id === 'vavotv' ? repairVavotvName(cleanedName) : cleanedName;
      if (excludedNames.has(channelStem(name))) { current = null; continue; }
      current = {
        key: channelStem(name),
        name,
        poster: cleanHttpsUrl(attrs['tvg-logo']),
        genres: categoryGenres(attrs['group-title']),
        rawName: displayName,
        backup: attrs['tvg-backup'],
      };
      continue;
    }
    if (line.startsWith('#')) continue;
    if (!current) continue;
    const info = current;
    current = null;
    if (!info.key) continue;
    const urls = [sourceUrl(line), sourceUrl(info.backup)];
    const sources = [];
    for (const url of urls) {
      if (!url || sources.some(s => s.url === url)) continue;
      sources.push({ url, height: inferHeight(url, info.rawName), provider: service.name });
    }
    if (!sources.length) continue;
    rows.push({
      key: info.key,
      name: info.name,
      poster: info.poster,
      genres: info.genres,
      sources,
    });
  }
  return rows;
}

export function parseIptvNexusChannels(text, service) {
  const data = JSON.parse(text);
  if (!Array.isArray(data)) throw Error('parse-failed');
  const rows = [];
  for (const c of data) {
    if (!c || typeof c.name !== 'string') continue;
    const name = cleanChannelName(c.name);
    const key = channelStem(name);
    if (!key) continue;
    const streams = (Array.isArray(c.streams) ? c.streams : []).slice().sort((a, b) =>
      Number(b?.health?.status === 'online') - Number(a?.health?.status === 'online')
      || (Number(b?.rank) || 0) - (Number(a?.rank) || 0)
    );
    const sources = [];
    for (const s of streams) {
      if (s?.health?.status === 'blocked') continue;
      const url = cleanHttpsUrl(s?.url);
      if (!url) continue;
      const height = Number(s?.health?.media?.height) || inferHeight('', s?.quality || '') || inferHeight(url, s?.title || '');
      sources.push({ url, height, provider: service.name });
    }
    rows.push({
      key,
      name,
      poster: cleanHttpsUrl(c.logo),
      genres: categoryGenres(c.categories),
      sources,
    });
  }
  return rows;
}

export function parseUmutChannels(text, service) {
  const data = JSON.parse(text);
  const channels = Array.isArray(data?.channels) ? data.channels : Array.isArray(data) ? data : null;
  if (!channels) throw Error('parse-failed');
  const rows = [];
  for (const c of channels) {
    if (!c || typeof c.name !== 'string') continue;
    const name = cleanChannelName(c.name);
    const key = channelStem(name);
    const url = cleanHttpsUrl(c.url);
    if (!key || !url) continue;
    rows.push({
      key,
      name,
      poster: cleanHttpsUrl(c.logo),
      genres: categoryGenres(c.category),
      sources: [{ url, height: inferHeight(url, c.name), provider: service.name }],
    });
  }
  return rows;
}

export function parseUsaTvNextChannels(text, service) {
  const data = JSON.parse(text);
  const metas = Array.isArray(data?.metas) ? data.metas : null;
  if (!metas) throw Error('parse-failed');
  const rows = [];
  for (const m of metas) {
    if (!m || typeof m.name !== 'string') continue;
    const name = cleanChannelName(m.name);
    const key = channelStem(name);
    if (!key) continue;
    const sources = [];
    for (const s of Array.isArray(m.streams) ? m.streams : []) {
      const url = cleanHttpsUrl(s?.url);
      if (!url) continue;
      let height = inferHeight(url, `${s?.name || ''} ${s?.description || ''}`);
      if (!height && /\bHD\b/i.test(s?.name || '')) height = 720;
      else if (!height && /\bSD\b/i.test(s?.name || '')) height = 480;
      const stream = {
        ...(typeof s.name === 'string' && s.name ? { name: s.name } : {}),
        ...(typeof s.description === 'string' && s.description ? { description: s.description } : {}),
        ...(s.behaviorHints && typeof s.behaviorHints === 'object' ? { behaviorHints: s.behaviorHints } : {}),
      };
      sources.push({ url, height, provider: service.name, stream });
    }
    rows.push({
      key,
      name,
      poster: cleanHttpsUrl(m.poster) || cleanHttpsUrl(m.logo),
      genres: categoryGenres([...(Array.isArray(m.genres) ? m.genres : []), m.genre]),
      sources,
    });
  }
  return rows;
}

function capServiceChannels(channels, maxChannels) {
  const max = Math.floor(Number(maxChannels));
  if (!Number.isFinite(max) || max <= 0 || channels.length <= max) return channels;
  return channels
    .map((channel, index) => ({
      channel,
      index,
      height: Math.max(0, ...channel.sources.map(source => Number(source.height) || 0)),
    }))
    .sort((a, b) =>
      b.height - a.height
      || b.channel.sources.length - a.channel.sources.length
      || b.channel.genres.length - a.channel.genres.length
      || a.index - b.index
    )
    .slice(0, max)
    .sort((a, b) => a.index - b.index)
    .map(item => item.channel);
}

export function parseServicePayloads(service, payloads) {
  const list = (Array.isArray(payloads) ? payloads : [payloads]).filter(x => typeof x === 'string');
  const parsed = [];
  let updatedAt = null;
  for (const payload of list) {
    let rows;
    if (service.format === 'm3u') rows = parseM3UChannels(payload, service);
    else if (service.format === 'iptv-nexus') rows = parseIptvNexusChannels(payload, service);
    else if (service.format === 'umut-iptv') {
      rows = parseUmutChannels(payload, service);
      try {
        const data = JSON.parse(payload);
        if (typeof data?.updated_at === 'string') updatedAt = data.updated_at;
      } catch {}
    } else if (service.format === 'usa-tv-next') rows = parseUsaTvNextChannels(payload, service);
    else throw Error('invalid-endpoint');
    parsed.push(...rows);
  }
  const merged = mergeServiceChannels(parsed, service.maxPerChannel, service.preserveSourceOrder === true);
  return {
    channels: sortChannels(capServiceChannels(merged, service.maxChannels)),
    updatedAt,
  };
}

export function extractPlaylistUrls(html) {
  const text = String(html || '').replaceAll('\\/', '/').replaceAll('&amp;', '&');
  const matches = text.match(/https:\/\/[^\s"'<>\\]+?\.m3u8?(?:\?[^\s"'<>\\]*)?/gi) || [];
  const urls = [];
  for (const match of matches) {
    const url = cleanHttpsUrl(match);
    if (url && !urls.includes(url)) urls.push(url);
    if (urls.length >= 5) break;
  }
  return urls;
}

export async function fetchService(service, fetchImpl = globalThis.fetch) {
  const endpoints = Array.isArray(service?.endpoints) ? service.endpoints : service?.endpoint ? [service.endpoint] : [];
  if (!service?.id || !service?.name || !endpoints.length) throw Error('invalid-endpoint');
  if (!['m3u', 'iptv-nexus', 'umut-iptv', 'usa-tv-next'].includes(service.format)) throw Error('invalid-endpoint');
  const maxBytes = Number(service.maxBytes) > 0 ? Number(service.maxBytes) : SERVICE_MAX_BYTES;
  const fetchText = async endpoint => {
    const u = new URL(endpoint);
    if (u.protocol !== 'https:' || u.username || u.password) throw Error('invalid-endpoint');
    const res = await fetchImpl(endpoint, {
      redirect: 'follow',
      signal: AbortSignal.timeout(15000),
      headers: { 'User-Agent': 'ARMAGEDDON-LIVE/1.0', Accept: '*/*' },
    });
    if (!res.ok) {
      try { await res.body?.cancel(); } catch {}
      throw Error('http-' + res.status);
    }
    const declared = Number(res.headers.get('content-length') || 0);
    if (declared > maxBytes) throw Error('too-large');
    const text = await res.text();
    if (text.length > maxBytes) throw Error('too-large');
    return text;
  };
  const fetchAll = async list => {
    const payloads = [];
    const errors = [];
    for (const endpoint of list) {
      try { payloads.push(await fetchText(endpoint)); }
      catch (e) { errors.push(safeError(e)); }
    }
    return { payloads, errors };
  };
  let activeEndpoints = endpoints;
  let result = { payloads: [], errors: [] };
  if (typeof service.page === 'string' && service.page) {
    try {
      const html = await fetchText(service.page);
      const found = extractPlaylistUrls(html);
      if (found.length) {
        const discovered = await fetchAll(found);
        if (discovered.payloads.length) {
          activeEndpoints = found;
          result = discovered;
        }
      }
    } catch {}
  }
  if (!result.payloads.length) result = await fetchAll(endpoints);
  const { payloads, errors } = result;
  if (!payloads.length) throw Error(errors[0] || 'fetch-failed');
  let parsed;
  try {
    parsed = parseServicePayloads(service, payloads);
  } catch {
    throw Error('parse-failed');
  }
  if (!parsed.channels.length) throw Error('empty');
  const sourceCount = parsed.channels.reduce((n, c) => n + c.sources.length, 0);
  return {
    id: service.id,
    name: service.name,
    homepage: service.homepage || null,
    fetchedAt: Date.now(),
    updatedAt: parsed.updatedAt || null,
    channels: parsed.channels,
    stats: { channels: parsed.channels.length, sources: sourceCount, endpoints: activeEndpoints.length, errors },
  };
}
