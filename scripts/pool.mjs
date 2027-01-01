// Advanced broadcast pool: canonical channel index, multi-lane source scoring,
// health-aware ranking, tie rotation and URL-free pool status.

export const ROTATION_MS = 10 * 60 * 1000;
export const STALE_MS = 6 * 60 * 60 * 1000;
export const DEAD_FAILURES = 3;

export function namesKey(s) {
  return String(s ?? '').toLowerCase().replace(/ı/g, 'i').normalize('NFD').replace(/[^a-z0-9]/g, '');
}

// Provider spellings that refer to the same broadcast. Keys are canonical
// channel stems after cleanChannelName() and trailing " TV" removal.
const CHANNEL_ALIASES = new Map(Object.entries({
  trtspor2: 'trtsporyildiz',
  trt2kultursanat: 'trt2',
  trt3: 'tbmm',
  trt3tbmm: 'tbmm',
  trt3tbmmtv: 'tbmm',
  trtkurd: 'trtkurdi',
  trttrk: 'trtturk',
  trtmzk: 'trtmuzik',
  trtocuk: 'trtcocuk',
  trt4k: 'trt4k',
  cnntrk: 'cnnturk',
  habertrk: 'haberturk',
  akt: 'akit',
  bengtrk: 'benguturk',
  dreamtrk: 'dreamturk',
  powertrk: 'powerturk',
  mnkago: 'minikago',
  mnkaocuk: 'minikacocuk',
  alzahratvturkish: 'alzahratvturkic',
  ekolsports: 'ekolsport',
  a2tv: 'a2',
  discoveryid: 'investigationdiscovery',
  ntvhaber: 'ntv',
  kanal360: '360',
  bein1: 'beinsports1',
  natgeo: 'nationalgeographic',
  natgeowild: 'nationalgeographicwild',
  nhkenglish: 'nhkworldjapan',
  nhkworld: 'nhkworldjapan',
  cbsnews247: 'cbsnews',
  euronewsen: 'euronewsenglish',
  cgtnnews: 'cgtnenglish',
  bloombergeu: 'bloombergeurope',
  livenowfox: 'livenowfromfox',
}));

const QUALITY_TOKEN = '(?:2160|1440|1080|900|720|576|540|480|360|288|240)[pP]?|4K|UHD|FHD|HD\\+?|SD|RAW|H\\.?265|HEVC|ʜᴅ|\\d+\\s*FPS';
const COUNTRY_TAG = 'Turkiye|Türkiye|Turkey|TÜRKİYE|UK|US|AR|NL|TR|DE|FR|Germany|France';

export function cleanChannelName(name) {
  let s = String(name ?? '').normalize('NFC').replace(/\s+/g, ' ').trim();
  // TRT 4K and Kanal 360 are channel names, not quality suffixes.
  const protectTrt4k = /^TRT\s+4K(?:\s|\(|\[|$)/i.test(s);
  if (protectTrt4k) s = s.replace(/^TRT\s+4K/i, 'TRT\uE0004K');
  const protectKanal360 = /^KANAL\s+360(?:\s|\(|\[|$)/i.test(s);
  if (protectKanal360) s = s.replace(/^KANAL\s+360/i, 'KANAL\uE001360');
  for (let i = 0; i < 8; i++) {
    const next = s
      .replace(/\s*\(\d+\)\s*$/, '')
      .replace(/\s+\[[^\]]*\]\s*$/, '')
      .replace(new RegExp(`\\s*[([][^)\\]]*(?:\\b(?:${QUALITY_TOKEN}|Geo-blocked|Not 24\\/7|${COUNTRY_TAG})\\b)[^)\\]]*[)\\]]\\s*$`, 'i'), '')
      .replace(new RegExp(`\\s+(?:${QUALITY_TOKEN}|Geo-blocked|Not 24\\/7|${COUNTRY_TAG})\\s*$`, 'i'), '')
      .replace(/[ⒼⓈⓉ]/g, '')
      .trim();
    if (next === s) break;
    s = next;
  }
  if (protectTrt4k) s = s.replace('\uE000', ' ');
  if (protectKanal360) s = s.replace('\uE001', ' ');
  return s || String(name ?? '').trim();
}

// One canonical key for a broadcast across direct feeds, listings, groups and
// runtime services. Display names keep their original wording.
export function channelStem(name) {
  const cleaned = cleanChannelName(name);
  // Providers mix "Kanal TV" and "KanalTV" spellings for the same broadcast.
  // Keep short names like ATV/NTV intact; they are not "<brand> TV".
  const withoutTv = cleaned.length > 3 ? cleaned.replace(/(?:\s+TV|TV)$/i, '').trim() : cleaned;
  const key = namesKey(withoutTv || cleaned || name);
  const exxen = key.match(/^exxen(?:tv)?spor(s)?(\d+)$/);
  if (exxen) return 'exxensports' + exxen[2];
  return CHANNEL_ALIASES.get(key) || key;
}

// Terms are normalized substrings; a leading "=" means an exact stem match.
export const GENRES = [
  { id: 'spor', name: 'Spor', terms: ['spor', 'sport', 'nba', 'fbtv', 'tjktv'] },
  { id: 'haber', name: 'Haber', terms: ['haber', 'news', 'cnn', '=ntv', 'bloomberg', 'dha', 'gzt', 'halktv', '=tv100', 'apara', 'cnbce', 'finans', 'tele1', 'ulusal', 'ulketv', 'trtworld', 'bbcworldnews', '=dwenglish', '=livenowfromfox', '=arirangworld', 'international', 'aljazeera', 'cgtn', 'france24', 'nhk', 'rtinternational', '24', '360', 'akit', 'tbmm', 'tvnet'] },
  { id: 'cocuk', name: 'Çocuk', terms: ['cocuk', 'cartoon', 'disney', 'minika', 'baby', 'moonbug', 'spacetoon', 'davinci', 'zarok'] },
  { id: 'sinema', name: 'Sinema & Dizi', terms: ['sinema', 'cinema', 'movie', 'film', 'dizi', 'series', '=fx', 'cine1', 'boxoffice', 'showmax'] },
  { id: 'muzik', name: 'Müzik', terms: ['muzik', 'kralpop', 'power', 'number1', 'dreamtv', 'dreamturk', 'radyogunes'] },
  { id: 'belgesel', name: 'Belgesel', terms: ['belgesel', 'documentary', 'discovery', 'nationalgeographic', 'viasat', 'history', 'tarih', 'lovenature', 'dmax', 'earth'] },
  { id: 'uluslararasi', name: 'Uluslararası', terms: ['trtworld', 'bbcworldnews', 'international', 'english', 'ingilizce', 'arabiya', 'arabi', 'avaz', 'kurdi', 'trtturk', 'cgtn', 'aljazeera', 'france24', 'nhk', 'rtinternational', 'bbc', '=arirangworld', '=livenowfromfox', '=nbcnewsnow', 'zahra', 'almahriah', 'elsharq', 'persiana', 'luys', 'avrupa', 'showturk'] },
  { id: 'kultur', name: 'Kültür & Yaşam', terms: ['diyanet', 'gurme', 'fashion', 'tlc', 'sat7', 'eba', 'artworld'] },
  { id: 'genel', name: 'Genel', terms: [] },
];

export function classifyGenres(name) {
  const key = namesKey(name);
  const found = GENRES.filter(g => g.terms.some(t => t.startsWith('=') ? key === t.slice(1) : key.includes(t))).map(g => g.id);
  if (found.includes('cocuk')) {
    const i = found.indexOf('kultur');
    if (i >= 0) found.splice(i, 1);
  }
  return found.length ? found : ['genel'];
}

export function inferHeight(url = '', label = '') {
  const text = String(label || '');
  if (/\b(4k|uhd)\b/i.test(text)) return 2160;
  const fromLabel = text.match(/(?:^|[^0-9])(2160|1440|1080|900|720|576|540|480|360|288|240)\s*[pP]?(?=$|[^0-9])/);
  if (fromLabel) return Number(fromLabel[1]);
  let path = String(url || '');
  try { path = new URL(path).pathname; } catch {}
  const fromUrl = path.match(/(?:^|[^0-9])(2160|1440|1080|900|720|576|540|480|360|288|240)\s*[pP]?(?=$|[^0-9])/);
  return fromUrl ? Number(fromUrl[1]) : 0;
}

export function qualityScore(height) {
  const n = Number(height) || 0;
  if (n >= 1080) return 25;
  if (n >= 720) return 21;
  if (n >= 576) return 17;
  if (n >= 480) return 13;
  if (n >= 360) return 8;
  if (n >= 240) return 4;
  return 12;
}

const LANE_BASE = { direct: 5, discover: 4, publisher: 4, service: 3, tvvoo: 2 };
export const LANE_ORDER = { direct: 0, discover: 1, publisher: 2, service: 3, tvvoo: 4 };

function addGenreHints(entry, hints) {
  const wanted = new Set((Array.isArray(hints) ? hints : []).filter(id => id && id !== 'genel' && GENRES.some(g => g.id === id)));
  if (!wanted.size) return;
  if (entry.genres.length === 1 && entry.genres[0] === 'genel') entry.genres = [];
  for (const id of wanted) if (!entry.genres.includes(id)) entry.genres.push(id);
  entry.genres.sort((a, b) => GENRES.findIndex(g => g.id === a) - GENRES.findIndex(g => g.id === b));
}

// Build one canonical channel per broadcast, merging direct CDN sources,
// publisher-discovery pages, page scrapers, runtime services and TvVoo/Vavoo backups.
export function buildPool({ direct = [], listings = [], groups = [], publisherSlugs = [], services = [] } = {}) {
  const channels = [];
  const byKey = new Map();
  const byDirectId = new Map();
  const byListingSlug = new Map();
  const byBackup = new Map();
  const byLiveKey = new Map();
  const byStem = new Map();

  const makeEntry = (key, name, poster, origin) => ({
    key, name: String(name), poster: typeof poster === 'string' && poster ? poster : null,
    genres: classifyGenres(name), origin,
    directId: null, listingSlug: null, groupName: null, liveKey: null,
    backup: null, trial: false,
    lanes: { direct: [], discover: null, publisher: null, service: [], tvvoo: [] },
  });
  const add = entry => { channels.push(entry); byKey.set(entry.key, entry); };
  const link = (map, key, entry) => { if (key != null && key !== '' && !map.has(key)) map.set(key, entry); };
  const addBackup = (entry, backup) => {
    if (typeof backup !== 'string' || !backup) return;
    if (!entry.lanes.tvvoo.includes(backup)) entry.lanes.tvvoo.push(backup);
    if (!byBackup.has(backup)) byBackup.set(backup, entry);
  };

  for (const d of direct) {
    if (!d || typeof d.id !== 'string') continue;
    const slug = d.id.startsWith('asp:direct-') ? d.id.slice('asp:direct-'.length) : d.id.replace(/^asp:/, '');
    const entry = makeEntry('direct-' + slug, d.name, d.poster, 'direct');
    entry.directId = d.id;
    entry.liveKey = entry.key;
    if (d.page) entry.lanes.discover = { page: d.page, rules: Array.isArray(d.rules) ? d.rules : [] };
    for (const s of d.sources || []) {
      if (!s || typeof s.url !== 'string' || !s.url) continue;
      entry.lanes.direct.push({
        url: s.url,
        provider: s.provider || 'Bilinmeyen',
        height: Number(s.height) || inferHeight(s.url),
      });
    }
    add(entry);
    link(byDirectId, d.id, entry);
    link(byLiveKey, entry.key, entry);
    link(byStem, channelStem(d.name), entry);
    addBackup(entry, d.backup);
  }

  for (const l of listings) {
    if (!l || typeof l.slug !== 'string') continue;
    const lStem = channelStem(l.name);
    let entry = (l.feed && byDirectId.get(l.feed)) || (l.backup && byBackup.get(l.backup)) || byStem.get(lStem) || null;
    if (!entry) {
      entry = makeEntry('ds-' + l.slug, l.name, l.poster, 'listing');
      add(entry);
      link(byStem, lStem, entry);
    }
    if (!entry.listingSlug) entry.listingSlug = l.slug;
    link(byListingSlug, l.slug, entry);
    if (l.feed && !entry.directId) { entry.directId = l.feed; link(byDirectId, l.feed, entry); }
    if (l.backup) addBackup(entry, l.backup);
    if (l.trial) entry.trial = true;
    if (!entry.poster && typeof l.poster === 'string' && l.poster) entry.poster = l.poster;
  }

  for (const g of groups) {
    if (!g || typeof g.name !== 'string') continue;
    const gStem = channelStem(g.name);
    let entry = (g.feed && byDirectId.get(g.feed)) || (g.backup && byBackup.get(g.backup)) || byStem.get(gStem) || null;
    if (!entry) {
      entry = makeEntry('g-' + namesKey(g.name), g.name, g.poster, 'group');
      add(entry);
      link(byStem, gStem, entry);
    }
    if (g.feed && !entry.directId) { entry.directId = g.feed; link(byDirectId, g.feed, entry); }
    if (g.backup) addBackup(entry, g.backup);
    if (!entry.poster && typeof g.poster === 'string' && g.poster) entry.poster = g.poster;
    if (!entry.groupName) entry.groupName = g.name;
    const liveKey = g.feed ? 'direct-' + g.feed.replace(/^asp:direct-/, '') : namesKey(g.name);
    if (!entry.liveKey || g.feed) entry.liveKey = liveKey;
    link(byLiveKey, liveKey, entry);
  }

  for (const svc of services || []) {
    if (!svc || typeof svc.id !== 'string' || !Array.isArray(svc.channels)) continue;
    for (const ch of svc.channels) {
      if (!ch || typeof ch.name !== 'string' || !Array.isArray(ch.sources) || !ch.sources.length) continue;
      const stem = channelStem(ch.name);
      if (!stem) continue;
      let entry = byStem.get(stem);
      if (!entry) {
        entry = makeEntry('svc-' + stem, ch.name, ch.poster, 'service');
        add(entry);
        link(byStem, stem, entry);
      }
      if (!entry.poster && typeof ch.poster === 'string' && ch.poster) entry.poster = ch.poster;
      addGenreHints(entry, ch.genres);
      for (const s of ch.sources) {
        if (!s || typeof s.url !== 'string' || !s.url) continue;
        if (entry.lanes.direct.some(x => x.url === s.url) || entry.lanes.service.some(x => x.url === s.url)) continue;
        entry.lanes.service.push({
          url: s.url,
          provider: s.provider || svc.name || 'Servis',
          height: Number(s.height) || inferHeight(s.url),
          lane: 'service',
          service: svc.id,
          serviceName: svc.name || svc.id,
          ...(s.stream && typeof s.stream === 'object' ? { stream: s.stream } : {}),
        });
      }
    }
  }

  for (const slug of publisherSlugs || []) {
    if (typeof slug !== 'string' || !slug) continue;
    const entry = byListingSlug.get(slug) || byDirectId.get('asp:direct-' + slug) || null;
    if (entry) entry.lanes.publisher = slug;
  }

  const richness = e => e.lanes.direct.length * 10 + e.lanes.service.length * 3 + (e.lanes.tvvoo.length ? 4 : 0) + (e.lanes.publisher ? 2 : 0) + (e.lanes.discover ? 1 : 0);
  for (const entry of channels) {
    entry.backup = entry.lanes.tvvoo[0] || null;
    entry.sourceCount = entry.lanes.direct.length + entry.lanes.service.length + (entry.lanes.discover ? 1 : 0) + (entry.lanes.publisher ? 1 : 0) + (entry.lanes.tvvoo.length ? 1 : 0);
  }
  channels.sort((a, b) => richness(b) - richness(a) || a.name.localeCompare(b.name, 'tr'));

  const genreCounts = new Map(GENRES.map(g => [g.id, 0]));
  for (const entry of channels) for (const id of entry.genres) genreCounts.set(id, (genreCounts.get(id) || 0) + 1);
  const genres = GENRES.map(g => ({ id: g.id, name: g.name, count: genreCounts.get(g.id) || 0 }));

  return { channels, byKey, byDirectId, byListingSlug, byBackup, byLiveKey, genres };
}

export function buildStateIndex(state, now = Date.now()) {
  const byUrl = new Map();
  const byProvider = new Map();
  for (const row of Object.values(state?.rows || {})) {
    if (!row || !Array.isArray(row.sources)) continue;
    const fresh = Number.isFinite(row.time) && now - row.time <= STALE_MS;
    for (const s of row.sources) {
      if (!s || typeof s.url !== 'string') continue;
      const provider = String(s.provider || 'Bilinmeyen');
      const failures = Math.max(0, Number(s.failures) || 0);
      const latencyMs = Number.isFinite(s.check?.latencyMs) ? s.check.latencyMs : null;
      byUrl.set(s.url, { provider, failures, latencyMs, checkedAt: row.time ?? null, fresh });
      if (!fresh) continue;
      const p = byProvider.get(provider) || { healthy: 0, degraded: 0, dead: 0, latencySum: 0, latencyN: 0 };
      if (failures === 0) {
        p.healthy++;
        if (latencyMs != null) { p.latencySum += latencyMs; p.latencyN++; }
      } else if (failures >= DEAD_FAILURES) p.dead++;
      else p.degraded++;
      byProvider.set(provider, p);
    }
  }
  return { byUrl, byProvider };
}

export function providerRates(state, now = Date.now()) {
  const { byProvider } = buildStateIndex(state, now);
  const rates = {};
  for (const [provider, p] of byProvider) {
    const ok = p.healthy + 0.5 * p.degraded;
    rates[provider] = (ok + 1) / (p.healthy + p.degraded + p.dead + 2);
  }
  return rates;
}

export function scoreCandidate(candidate, { now = Date.now(), rates = {} } = {}) {
  const lane = LANE_ORDER[candidate.lane] != null ? candidate.lane : 'direct';
  const known = candidate.failures !== null && candidate.failures !== undefined;
  const fresh = candidate.checkedAt != null && now - candidate.checkedAt <= STALE_MS;
  const healthy = known && fresh && candidate.failures <= 0;
  let health;
  if (!known || !fresh) health = 34;
  else if (candidate.failures <= 0) health = 45;
  else if (candidate.failures === 1) health = 20;
  else if (candidate.failures === 2) health = 8;
  else health = 0;

  const quality = qualityScore(candidate.height);
  const provider = String(candidate.provider || 'Bilinmeyen');
  const rate = Object.prototype.hasOwnProperty.call(rates, provider) ? rates[provider] : 0.5;
  const providerScore = Math.round(15 * rate);

  const latencyMs = Number.isFinite(candidate.latencyMs) ? candidate.latencyMs : null;
  let latency;
  if (healthy && latencyMs != null) {
    if (latencyMs <= 150) latency = 10;
    else if (latencyMs <= 300) latency = 9;
    else if (latencyMs <= 600) latency = 7;
    else if (latencyMs <= 1200) latency = 4;
    else if (latencyMs <= 2500) latency = 2;
    else latency = 0;
  } else latency = healthy ? 8 : 4;
  const lanePts = LANE_BASE[lane] ?? 0;
  return {
    score: health + quality + providerScore + latency + lanePts,
    breakdown: { health, quality, provider: providerScore, latency, lane: lanePts },
  };
}

function healthTier(candidate, now) {
  const known = candidate.failures !== null && candidate.failures !== undefined;
  const fresh = candidate.checkedAt != null && now - candidate.checkedAt <= STALE_MS;
  if (!known || !fresh) return 2;
  if (Number(candidate.failures) <= 0) return 3;
  if (Number(candidate.failures) >= DEAD_FAILURES) return 0;
  return 1;
}

function hashKey(s) {
  let h = 2166136261;
  const text = String(s);
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

export function rankCandidates(candidates, { now = Date.now(), key = '', rates = {}, bucketMs = ROTATION_MS } = {}) {
  const best = new Map();
  for (const candidate of candidates || []) {
    if (!candidate || typeof candidate.url !== 'string' || !candidate.url) continue;
    const scored = { ...candidate, ...scoreCandidate(candidate, { now, rates }) };
    const prev = best.get(candidate.url);
    if (!prev || scored.score > prev.score || (scored.score === prev.score && (LANE_ORDER[scored.lane] ?? 9) < (LANE_ORDER[prev.lane] ?? 9))) {
      best.set(candidate.url, scored);
    }
  }
  const list = [...best.values()];
  const alive = list.filter(c => !(Number(c.failures) >= DEAD_FAILURES));
  const dead = list.filter(c => Number(c.failures) >= DEAD_FAILURES);
  const cmp = (a, b) => healthTier(b, now) - healthTier(a, now)
    || b.score - a.score
    || (LANE_ORDER[a.lane] ?? 9) - (LANE_ORDER[b.lane] ?? 9)
    || (Number(b.height) || 0) - (Number(a.height) || 0)
    || String(a.url).localeCompare(String(b.url));
  alive.sort(cmp);
  dead.sort(cmp);

  // Deterministic rotation among equal-score live candidates spreads load across mirrors.
  const bucket = Math.floor(now / bucketMs);
  for (let i = 0; i < alive.length;) {
    let j = i + 1;
    while (j < alive.length && healthTier(alive[j], now) === healthTier(alive[i], now) && alive[j].score === alive[i].score) j++;
    const n = j - i;
    if (n > 1) {
      const offset = (hashKey(key) + bucket) % n;
      if (offset) alive.splice(i, n, ...alive.slice(i + offset, j), ...alive.slice(i, i + offset));
    }
    i = j;
  }
  return alive.length ? alive : dead;
}

export function selectPool(pool, { genre = '', search = '', skip = 0 } = {}) {
  const genreKey = namesKey(genre);
  let genreId = null;
  if (genreKey) {
    const g = pool.genres.find(x => x.id === String(genre).toLowerCase() || namesKey(x.name) === genreKey);
    if (!g) return [];
    genreId = g.id;
  }
  const q = namesKey(search);
  const offset = Math.max(0, Math.floor(Number(skip) || 0));
  return pool.channels.filter(entry =>
    (!genreId || entry.genres.includes(genreId)) &&
    (!q || namesKey(entry.name).includes(q))
  ).slice(offset);
}

export function poolStatus(pool, state, { now = Date.now(), details = false } = {}) {
  const { byUrl } = buildStateIndex(state, now);
  const rates = providerRates(state, now);
  const providers = new Map();
  const laneChannels = { direct: 0, discover: 0, publisher: 0, service: 0, tvvoo: 0 };
  const sourceStates = { healthy: 0, degraded: 0, dead: 0, unchecked: 0 };
  const channelStates = { healthy: 0, degraded: 0, dead: 0, unchecked: 0, cold: 0 };
  let directSources = 0;
  let serviceSources = 0;
  const list = [];

  for (const entry of pool.channels) {
    if (entry.lanes.direct.length) laneChannels.direct++;
    if (entry.lanes.discover) laneChannels.discover++;
    if (entry.lanes.publisher) laneChannels.publisher++;
    if (entry.lanes.service.length) laneChannels.service++;
    if (entry.lanes.tvvoo.length) laneChannels.tvvoo++;
    let bestRank = -1;
    let evaluated = 0;
    const detailSources = [];

    const evaluate = (candidate, lane) => {
      evaluated++;
      const rec = byUrl.get(candidate.url);
      const fresh = !!(rec && rec.fresh);
      const failures = fresh ? rec.failures : null;
      const status = !fresh ? 'unchecked' : rec.failures === 0 ? 'healthy' : rec.failures >= DEAD_FAILURES ? 'dead' : 'degraded';
      sourceStates[status]++;
      const provider = String(candidate.provider || 'Bilinmeyen');
      const p = providers.get(provider) || { provider, channels: new Set(), sources: 0, checked: 0, healthy: 0, degraded: 0, dead: 0, unchecked: 0, latencySum: 0, latencyN: 0 };
      p.sources++; p.channels.add(entry.key);
      if (status === 'unchecked') p.unchecked++;
      else {
        p.checked++; p[status]++;
        if (status === 'healthy' && rec.latencyMs != null) { p.latencySum += rec.latencyMs; p.latencyN++; }
      }
      providers.set(provider, p);
      const scored = scoreCandidate({
        provider, height: candidate.height, lane,
        failures: failures ?? undefined,
        latencyMs: fresh ? rec.latencyMs : null,
        checkedAt: fresh ? rec.checkedAt : null,
      }, { now, rates });
      detailSources.push({
        lane, provider, height: Number(candidate.height) || 0, status, failures,
        latencyMs: fresh ? rec.latencyMs : null, score: scored.score,
      });
      return { status, score: scored.score };
    };
    const rankOf = status => ({ healthy: 3, degraded: 2, unchecked: 1, dead: 0 }[status]);

    for (const s of entry.lanes.direct) {
      directSources++;
      const r = evaluate(s, 'direct');
      const rank = rankOf(r.status);
      if (rank > bestRank) bestRank = rank;
    }
    const row = entry.directId ? state?.rows?.[entry.directId] : null;
    if (row && Array.isArray(row.sources)) {
      for (const s of row.sources) {
        if (!s || !s.auto || typeof s.url !== 'string') continue;
        const r = evaluate({ url: s.url, provider: s.provider || 'Yayıncı', height: Number(s.height) || inferHeight(s.url) }, 'discover');
        const rank = rankOf(r.status);
        if (rank > bestRank) bestRank = rank;
      }
    }
    for (const s of entry.lanes.service) {
      serviceSources++;
      const r = evaluate(s, 'service');
      const rank = rankOf(r.status);
      if (rank > bestRank) bestRank = rank;
    }

    if (!evaluated) channelStates.cold++;
    else if (bestRank === 3) channelStates.healthy++;
    else if (bestRank === 2) channelStates.degraded++;
    else if (bestRank === 1) channelStates.unchecked++;
    else if (bestRank === 0) channelStates.dead++;
    else channelStates.cold++;

    if (details) {
      list.push({
        key: entry.key, name: entry.name, origin: entry.origin, genres: entry.genres,
        lanes: {
          direct: entry.lanes.direct.length, discover: !!entry.lanes.discover,
          publisher: !!entry.lanes.publisher, service: entry.lanes.service.length,
          tvvoo: entry.lanes.tvvoo.length,
        },
        sources: detailSources,
      });
    }
  }

  const genreCounts = new Map(pool.genres.map(g => [g.id, 0]));
  for (const entry of pool.channels) for (const id of entry.genres) genreCounts.set(id, (genreCounts.get(id) || 0) + 1);

  const providerRows = [...providers.values()].map(p => {
    const rate = rates[p.provider] ?? 0.5;
    return {
      provider: p.provider,
      channels: p.channels.size,
      sources: p.sources,
      checked: p.checked,
      healthy: p.healthy,
      degraded: p.degraded,
      dead: p.dead,
      unchecked: p.unchecked,
      avgLatencyMs: p.latencyN ? Math.round(p.latencySum / p.latencyN) : null,
      reliability: Math.round(15 * rate * 10) / 10,
    };
  }).sort((a, b) => b.sources - a.sources || a.provider.localeCompare(b.provider, 'tr'));

  const toIso = value => {
    const n = Number(value);
    return Number.isFinite(n) && n > 0 ? new Date(n).toISOString() : null;
  };
  const refresh = state?.serviceRefresh && typeof state.serviceRefresh === 'object' ? state.serviceRefresh : null;
  const serviceProviders = refresh ? Object.values(refresh.providers || {}).map(p => ({
    id: String(p.id || ''),
    name: String(p.name || p.id || 'Servis'),
    ok: p.ok === true,
    error: p.error || null,
    channels: Number(p.channels) || 0,
    sources: Number(p.sources) || 0,
    fetchedAt: toIso(p.fetchedAt),
    updatedAt: typeof p.updatedAt === 'string' ? p.updatedAt : null,
    warnings: Array.isArray(p.warnings) ? p.warnings.length : 0,
  })).sort((a, b) => a.name.localeCompare(b.name, 'tr')) : [];

  const status = {
    updated: state?.updated || null,
    generatedAt: new Date(now).toISOString(),
    rotationMs: ROTATION_MS,
    channels: pool.channels.length,
    lanes: {
      direct: { channels: laneChannels.direct, sources: directSources },
      discover: { channels: laneChannels.discover },
      publisher: { channels: laneChannels.publisher },
      service: { channels: laneChannels.service, sources: serviceSources },
      tvvoo: { channels: laneChannels.tvvoo },
    },
    genres: pool.genres.map(g => ({ id: g.id, name: g.name, channels: genreCounts.get(g.id) || 0 })),
    health: { channels: channelStates, sources: sourceStates },
    providers: providerRows,
    services: {
      updated: state?.serviceUpdated || null,
      refreshedAt: toIso(refresh?.refreshedAt),
      checkedAt: toIso(refresh?.checkedAt),
      batchSize: Number(refresh?.batchSize) || null,
      providers: serviceProviders,
    },
  };
  if (details) status.channelsList = list;
  return status;
}
