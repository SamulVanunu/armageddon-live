import test from 'node:test';
import assert from 'node:assert/strict';
import { Monitor, plays } from '../worker.mjs';

const CATALOG_URLS = {
  iptvOrgTr: 'https://iptv-org.github.io/iptv/countries/tr.m3u',
  iptvOrgLang: 'https://iptv-org.github.io/iptv/languages/tur.m3u',
  freeTv: 'https://raw.githubusercontent.com/Free-TV/IPTV/master/playlists/playlist_turkey.m3u8',
  nexus: 'https://dearbulut.github.io/iptv/api/v1/by-country/tr.json',
  umut: 'https://raw.githubusercontent.com/umutderler66/turkiye-iptv-m3u-m3u8/main/channels.json',
  usa: 'https://raw.githubusercontent.com/yowmamasita/usa-tv-next/main/catalog/tv/all.json',
  anthology: 'https://raw.githubusercontent.com/falsisdev/anthology/main/providers/M3U/Liste/canli.m3u',
  antensizPage: 'https://antensiztv.com.tr/',
  antensizPlaylist: 'https://m3u.ch/pl/antensiz-test.m3u',
  vavotv: 'https://gist.githubusercontent.com/Realist33/7a2bfb5452cd155bf1b9c8132708c0eb/raw/VavoTvKategoriliLogolu.m3u',
  mjhTv: 'https://i.mjh.nz/all/kodi-tv.m3u8',
  mjhWorld: 'https://i.mjh.nz/world/kodi-tv.m3u8',
  iptvOrgGlobal: 'https://iptv-org.github.io/iptv/index.m3u',
  freeTvGlobal: 'https://raw.githubusercontent.com/Free-TV/IPTV/master/playlist.m3u8',
  pluto: 'https://raw.githubusercontent.com/BuddyChewChew/app-m3u-generator/main/playlists/plutotv_all.m3u',
  samsung: 'https://raw.githubusercontent.com/BuddyChewChew/app-m3u-generator/main/playlists/samsungtvplus_all.m3u',
  roku: 'https://raw.githubusercontent.com/BuddyChewChew/app-m3u-generator/main/playlists/roku_all.m3u',
  tubi: 'https://raw.githubusercontent.com/BuddyChewChew/app-m3u-generator/main/playlists/tubi_all.m3u',
  xeriomy: 'https://xeriomy.github.io/nuvio-live-tv/nuvio-live.m3u8',
};

function makeDb() {
  const kv = new Map();
  const cache = new Map();
  const checks = new Map();
  let alarm = null;
  const cursor = rows => ({ toArray: () => rows });
  const sql = {
    exec(query, ...args) {
      const q = query.replace(/\s+/g, ' ').trim();
      if (q.startsWith('CREATE TABLE')) return cursor([]);
      if (q === 'SELECT data FROM service_cache ORDER BY id') {
        return cursor([...cache.keys()].sort().map(id => ({ data: cache.get(id).data })));
      }
      if (q === 'SELECT id FROM service_cache') return cursor([...cache.keys()].sort().map(id => ({ id })));
      if (q === 'DELETE FROM service_cache WHERE id=?') { cache.delete(args[0]); return cursor([]); }
      if (q === 'INSERT INTO service_cache(id,data) VALUES(?,?) ON CONFLICT(id) DO UPDATE SET data=excluded.data'
        || q === 'INSERT INTO service_cache(id,data) VALUES(?,?)') {
        cache.set(args[0], { id: args[0], data: args[1] });
        return cursor([]);
      }
      if (q === 'SELECT k,data FROM source_checks') {
        return cursor([...checks.keys()].map(k => ({ k, data: JSON.stringify(checks.get(k)) })));
      }
      if (q === 'SELECT k FROM source_checks') {
        return cursor([...checks.keys()].map(k => ({ k })));
      }
      if (q === 'SELECT k,t FROM source_checks') {
        return cursor([...checks.keys()].map(k => ({ k, t: checks.get(k).time })));
      }
      if (q === 'SELECT data FROM source_checks WHERE k=?') {
        return cursor(checks.has(args[0]) ? [{ data: JSON.stringify(checks.get(args[0])) }] : []);
      }
      if (q === 'INSERT INTO source_checks(k,t,data) VALUES(?,?,?) ON CONFLICT(k) DO UPDATE SET t=excluded.t,data=excluded.data') {
        checks.set(args[0], JSON.parse(args[2]));
        return cursor([]);
      }
      if (q === 'DELETE FROM source_checks WHERE k=?') { checks.delete(args[0]); return cursor([]); }
      throw Error('Unsupported fake SQL: ' + q);
    },
  };
  return {
    sql,
    kv,
    cache,
    checks,
    async get(key) { return kv.has(key) ? structuredClone(kv.get(key)) : undefined; },
    async put(key, value) { kv.set(key, structuredClone(value)); },
    async getAlarm() { return alarm; },
    async setAlarm(time) { alarm = time; },
  };
}

function makeFetchStub() {
  const calls = [];
  const overrides = new Map();
  let streamFail = new Set();
  const payloads = {
    [CATALOG_URLS.iptvOrgTr]: '#EXTM3U\n#EXTINF:-1 group-title="Haber",Alpha TV (720p)\nhttps://cdn.alpha.test/live.m3u8\n',
    [CATALOG_URLS.iptvOrgLang]: '#EXTM3U\n#EXTINF:-1 group-title="Spor",Beta TV (1080p)\nhttps://cdn.beta.test/live.m3u8\n',
    [CATALOG_URLS.freeTv]: '#EXTM3U\n#EXTINF:-1,TRT Deneme\nhttps://cdn.freetv.test/live.m3u8\n',
    [CATALOG_URLS.nexus]: JSON.stringify([{
      name: 'Nexus Kanal', categories: ['news'],
      streams: [{ url: 'https://cdn.nexus.test/live.m3u8', quality: '1080p', health: { status: 'online' } }],
    }]),
    [CATALOG_URLS.umut]: JSON.stringify({
      updated_at: '2026-12-29 15:12:25 (TSİ)',
      channels: [{ name: 'Umut Kanal', category: 'Haber', url: 'https://cdn.umut.test/live.m3u8' }],
    }),
    [CATALOG_URLS.usa]: JSON.stringify({
      metas: [{ name: 'USA Kanal', streams: [{ url: 'https://cdn.usa.test/live.m3u8', name: 'HD', description: 'Web' }] }],
    }),
    [CATALOG_URLS.anthology]: '#EXTM3U\n#EXTINF:-1 tvg-name="Anthology Kanal" tvg-backup="https://cdn.anthology.test/yedek.m3u8" group-title="🇹🇷 HABER KANALLARI",Anthology Kanal HD\nhttps://cdn.anthology.test/live.m3u8\n',
    [CATALOG_URLS.antensizPage]: `<script>const M3U_URL = "${CATALOG_URLS.antensizPlaylist}";</script>`,
    [CATALOG_URLS.antensizPlaylist]: '#EXTM3U\n#EXTINF:-1 group-title="TR",Antensiz Kanal HD\nhttps://cdn.antensiz.test/live.m3u8\n',
    [CATALOG_URLS.vavotv]: '#EXTM3U\n#EXTINF:-1 group-title="Haber | RAW",Vavo Kanal HD\nhttp://cdn.vavo.test/live.m3u8\n',
    [CATALOG_URLS.mjhTv]: '#EXTM3U\n#EXTINF:-1 group-title="Au",Mihj TV (720p)\nhttps://cdn.mjh.test/live.m3u8\n',
    [CATALOG_URLS.mjhWorld]: '#EXTM3U\n#EXTINF:-1 group-title="World",Mihj World (1080p)\nhttps://cdn.mjh.test/world.m3u8\n',
    [CATALOG_URLS.iptvOrgGlobal]: '#EXTM3U\n#EXTINF:-1 group-title="News",Global News HD\nhttps://cdn.iptvglobal.test/live.m3u8\n',
    [CATALOG_URLS.freeTvGlobal]: '#EXTM3U\n#EXTINF:-1 group-title="UK",Free Global\nhttps://cdn.freeglobal.test/live.m3u8\n',
    [CATALOG_URLS.pluto]: '#EXTM3U\n#EXTINF:-1 group-title="United States",Pluto Demo\nhttps://jmp2.uk/plu-demo.m3u8\n',
    [CATALOG_URLS.samsung]: '#EXTM3U\n#EXTINF:-1 group-title="United States",Samsung Demo\nhttps://jmp2.uk/stvp-DEMO\n',
    [CATALOG_URLS.roku]: '#EXTM3U\n#EXTINF:-1 group-title="News",Roku Demo\nhttps://jmp2.uk/rok-demo.m3u8\n',
    [CATALOG_URLS.tubi]: '#EXTM3U\n#EXTINF:-1 group-title="Fast Tubi",Tubi Demo\nhttps://cdn.tubi.test/live.m3u8\n',
    [CATALOG_URLS.xeriomy]: '#EXTM3U\n#EXTINF:-1 group-title="News",Xeriomy Demo\nhttps://cdn.xeriomy.test/live.m3u8\n',
  };
  const fetchImpl = async (url, opts) => {
    calls.push(String(url));
    if (overrides.has(url)) return overrides.get(url)();
    if (Object.prototype.hasOwnProperty.call(payloads, url)) return new Response(payloads[url], { status: 200 });
    if (url.endsWith('.m3u8')) {
      if (streamFail.has(url)) return new Response('blocked', { status: 403 });
      const host = new URL(url).host;
      return new Response(`#EXTM3U\n#EXTINF:-1,Live\nhttps://${host}/seg.ts\n`, { status: 200 });
    }
    if (url.endsWith('/seg.ts')) {
      const bytes = new Uint8Array(5000);
      for (const i of [0, 188, 376, 564, 752]) bytes[i] = 0x47;
      return new Response(bytes, { status: 200 });
    }
    return new Response('not found', { status: 404 });
  };
  return {
    calls,
    overrides,
    streamFail,
    setStreamFail(url) { streamFail.add(url); },
    clearStreamFail(url) { streamFail.delete(url); },
    fetch: fetchImpl,
  };
}

async function withFetch(stub, fn) {
  const real = globalThis.fetch;
  globalThis.fetch = stub.fetch;
  try { return await fn(); } finally { globalThis.fetch = real; }
}

const sourceRequest = (path, method = 'GET') => new Request('https://internal' + path, { method });

test('sources DO refreshes all configured catalogs once, then health-checks batches without refetching', async () => {
  const db = makeDb();
  const stub = makeFetchStub();
  const pending = [];
  const monitor = new Monitor({ storage: db, waitUntil: p => pending.push(p) });

  await withFetch(stub, async () => {
    const tickRes = await monitor.fetch(sourceRequest('/sources/tick', 'POST'));
    assert.equal(tickRes.status, 200);
    const tick = await tickRes.json();
    assert.equal(tick.ok, true);
    assert.equal(tick.refreshedAt, 0);
    assert.equal(pending.length, 1);
    await pending.shift();

    const stateRes = await monitor.fetch(sourceRequest('/sources/state'));
    const state = await stateRes.json();
    assert.equal(state.services.length, 16);
    assert.equal(state.services.reduce((n, s) => n + s.channels.length, 0), 18);
    assert.deepEqual(state.services.find(s => s.id === 'anthology').channels[0].sources.map(s => s.url), [
      'https://cdn.anthology.test/live.m3u8',
      'https://cdn.anthology.test/yedek.m3u8',
    ]);
    assert.deepEqual(Object.keys(state.rows), []);
    assert.ok(state.refreshedAt > 0);
    assert.equal(state.version, 1);
    for (const p of Object.values(state.refresh.providers)) {
      assert.equal(p.ok, true);
      assert.equal(p.error, null);
      assert.ok(p.channels > 0);
      assert.ok(p.sources > 0);
    }
    assert.equal(state.refresh.providers['umut-iptv'].updatedAt, '2026-12-29 15:12:25 (TSİ)');
    assert.equal(state.refresh.providers.vavotv.ok, true);
    assert.deepEqual(state.services.find(s => s.id === 'vavotv').channels[0].sources.map(s => s.url), ['https://cdn.vavo.test/live.m3u8']);
    assert.equal(state.services.find(s => s.id === 'mjh-nz').channels.length, 2);
    assert.equal(stub.calls.length, 19, 'nineteen catalog requests including the rendered page and its playlist');

    const checkRes = await monitor.fetch(sourceRequest('/sources/check', 'POST'));
    const checked = await checkRes.json();
    assert.equal(Object.keys(checked.rows).length, 8, 'the health batch is capped at 8 channels');
    for (const [key, row] of Object.entries(checked.rows)) {
      assert.match(key, /^svc:[a-z-]+:/);
      assert.ok(row.time > 0);
      assert.ok(row.sources.length >= 1);
      if (key === 'svc:anthology:anthologykanal') assert.equal(row.sources.length, 2);
      else assert.equal(row.sources.length, 1);
      for (const s of row.sources) {
        assert.equal(s.failures, 0);
        assert.ok(s.check.latencyMs >= 0);
      }
    }
    assert.equal(stub.calls.length, 37, '18 stream requests for the first nine health sources plus segment checks');
    const callsAfterCheck = stub.calls.length;

    const reused = await (await monitor.fetch(sourceRequest('/sources/check', 'POST'))).json();
    assert.equal(Object.keys(reused.rows).length, 8);
    assert.equal(stub.calls.length, callsAfterCheck, 'fresh cache and scan gap reuse stored health');
    const alarmAt = await db.getAlarm();
    assert.ok(alarmAt > Date.now());
    assert.ok(alarmAt - Date.now() <= 65000, 'source scanner reschedules within one minute');
  });
});

test('source scanner round-robins services so large catalogs cannot starve newer services', async () => {
  const db = makeDb();
  const stub = makeFetchStub();
  const monitor = new Monitor({ storage: db, waitUntil: () => {} });

  await withFetch(stub, async () => {
    await monitor.fetch(sourceRequest('/sources/check', 'POST'));
    const firstBatch = await (await monitor.fetch(sourceRequest('/sources/check', 'POST'))).json();
    assert.equal(Object.keys(firstBatch.rows).length, 8);
    let meta = await db.get('sources:meta');
    meta.checkedAt = 0;
    await db.put('sources:meta', meta);
    const afterTwo = await (await monitor.fetch(sourceRequest('/sources/check', 'POST'))).json();
    assert.equal(Object.keys(afterTwo.rows).length, 16);
    for (const service of ['antensiztv', 'vavotv', 'pluto-tv', 'roku-channel', 'samsung-tv-plus', 'tubi-tv', 'xeriomy-live']) {
      assert.ok(Object.keys(afterTwo.rows).some(key => key.startsWith(`svc:${service}:`)), `${service} should be checked within the first two batches`);
    }
  });
});

test('sources DO keeps cached channels on refresh failure, updates on success, prunes stale rows and tracks failures', async () => {
  const db = makeDb();
  const stub = makeFetchStub();
  const monitor = new Monitor({ storage: db, waitUntil: () => {} });

  await withFetch(stub, async () => {
    await monitor.fetch(sourceRequest('/sources/check', 'POST'));
    await monitor.fetch(sourceRequest('/sources/check', 'POST')); // health rows
    let meta = await db.get('sources:meta');
    assert.equal(meta.version, 1);

    // Make Nexus fail and Umut update on the next refresh cycle.
    meta.providers['iptv-nexus'].fetchedAt = 0;
    meta.providers['umut-iptv'].fetchedAt = 0;
    meta.checkedAt = 0;
    await db.put('sources:meta', meta);
    stub.overrides.set(CATALOG_URLS.nexus, () => new Response('down', { status: 503 }));
    stub.overrides.set(CATALOG_URLS.umut, () => new Response(JSON.stringify({
      updated_at: '2026-12-30 09:00:00 (TSİ)',
      channels: [
        { name: 'Umut Kanal', category: 'Haber', url: 'https://cdn.umut.test/live.m3u8' },
        { name: 'Umut Yeni', category: 'Spor', url: 'https://cdn.umut.test/yeni.m3u8' },
      ],
    }), { status: 200 }));

    const afterRefresh = await monitor.fetch(sourceRequest('/sources/check', 'POST'));
    const refreshed = await afterRefresh.json();
    meta = await db.get('sources:meta');
    assert.equal(meta.version, 2);
    assert.equal(refreshed.refresh.providers['iptv-nexus'].ok, false);
    assert.equal(refreshed.refresh.providers['iptv-nexus'].error, 'http-503');
    assert.equal(refreshed.refresh.providers['iptv-nexus'].channels, 1, 'failure keeps cached channel count');
    const nexusCache = refreshed.services.find(s => s.id === 'iptv-nexus');
    assert.equal(nexusCache.channels.length, 1, 'failed refresh keeps cached channels');
    const umutCache = refreshed.services.find(s => s.id === 'umut-iptv');
    assert.equal(umutCache.channels.length, 2);
    assert.equal(refreshed.refresh.providers['umut-iptv'].ok, true);
    assert.equal(refreshed.refresh.providers['umut-iptv'].updatedAt, '2026-12-30 09:00:00 (TSİ)');
    assert.equal(refreshed.refresh.providers['umut-iptv'].channels, 2);

    // Failed providers retry after the short backoff instead of the full refresh interval.
    meta = await db.get('sources:meta');
    meta.providers['iptv-nexus'].fetchedAt = Date.now() - 6 * 60 * 1000;
    await db.put('sources:meta', meta);
    stub.overrides.delete(CATALOG_URLS.nexus);
    const retried = await (await monitor.fetch(sourceRequest('/sources/check', 'POST'))).json();
    assert.equal(retried.refresh.providers['iptv-nexus'].ok, true);
    assert.equal(retried.refresh.providers['iptv-nexus'].error, null);
    assert.equal(db.kv.get('sources:meta').version, 3);

    // Obsolete cache rows are pruned and deleted source rows do not linger.
    db.sql.exec('INSERT INTO service_cache(id,data) VALUES(?,?)', 'obsolete', JSON.stringify({ id: 'obsolete', channels: [] }));
    meta = await db.get('sources:meta');
    for (const p of Object.values(meta.providers)) p.fetchedAt = Date.now();
    meta.checkedAt = 0;
    await db.put('sources:meta', meta);
    stub.clearStreamFail('https://cdn.nexus.test/live.m3u8');
    stub.setStreamFail('https://cdn.nexus.test/live.m3u8');
    db.checks.get('svc:iptv-nexus:nexuskanal').time = 0;
    let pruned = await (await monitor.fetch(sourceRequest('/sources/check', 'POST'))).json();
    assert.equal(pruned.services.length, 16);
    assert.equal(pruned.services.some(s => s.id === 'obsolete'), false);
    assert.equal(pruned.rows['svc:iptv-nexus:nexuskanal'].sources[0].failures, 1);

    // Repeated failed checks increment failures up to the circuit-breaker limit.
    for (const expected of [2, 3, 3]) {
      meta = await db.get('sources:meta');
      meta.checkedAt = 0;
      await db.put('sources:meta', meta);
      db.checks.get('svc:iptv-nexus:nexuskanal').time = 0;
      pruned = await (await monitor.fetch(sourceRequest('/sources/check', 'POST'))).json();
      assert.equal(pruned.rows['svc:iptv-nexus:nexuskanal'].sources[0].failures, expected);
    }

    // Recovery resets failures to zero.
    stub.clearStreamFail('https://cdn.nexus.test/live.m3u8');
    meta = await db.get('sources:meta');
    meta.checkedAt = 0;
    await db.put('sources:meta', meta);
    db.checks.get('svc:iptv-nexus:nexuskanal').time = 0;
    pruned = await (await monitor.fetch(sourceRequest('/sources/check', 'POST'))).json();
    assert.equal(pruned.rows['svc:iptv-nexus:nexuskanal'].sources[0].failures, 0);
  });
});

test('plays accepts encrypted HLS segments without clear TS sync bytes but still rejects HTML bodies', async () => {
  const encrypted = new Uint8Array(5000);
  for (let i = 0; i < encrypted.length; i++) encrypted[i] = (i * 37 + 11) & 255;
  encrypted[0] = 0x11;
  const html = new TextEncoder().encode('<!DOCTYPE html><html><body>blocked</body></html>');
  const routes = new Map([
    ['https://cdn.example.test/encrypted.m3u8', () => new Response('#EXTM3U\n#EXT-X-KEY:METHOD=AES-128,URI="https://key.example.test/key"\n#EXTINF:-1,Live\nhttps://seg.example.test/enc.ts\n')],
    ['https://seg.example.test/enc.ts', () => new Response(encrypted)],
    ['https://cdn.example.test/encrypted-html.m3u8', () => new Response('#EXTM3U\n#EXT-X-KEY:METHOD=AES-128,URI="https://key.example.test/key"\n#EXTINF:-1,Live\nhttps://seg.example.test/enc-html.ts\n')],
    ['https://seg.example.test/enc-html.ts', () => new Response(html)],
  ]);
  const stub = { fetch: async url => routes.has(String(url)) ? routes.get(String(url))() : new Response('missing', { status: 404 }) };
  await withFetch(stub, async () => {
    const ok = {};
    assert.equal(await plays('https://cdn.example.test/encrypted.m3u8', ok), true);
    assert.equal(ok.reason, undefined);

    const blocked = {};
    assert.equal(await plays('https://cdn.example.test/encrypted-html.m3u8', blocked), false);
    assert.equal(blocked.reason, 'unexpected-content');
  });
});

test('plays follows public HTTPS redirects and rejects private or insecure hops', async () => {
  const ts = new Uint8Array(5000);
  for (const i of [0, 188, 376, 564, 752]) ts[i] = 0x47;
  const routes = new Map([
    ['https://i.mjh.nz/.r/demo.m3u8', () => new Response(null, { status: 302, headers: { Location: 'https://edge.example.test/master.m3u8' } })],
    ['https://edge.example.test/master.m3u8', () => new Response('#EXTM3U\n#EXTINF:-1,Live\nhttps://seg.example.test/chunk.ts\n')],
    ['https://seg.example.test/chunk.ts', () => new Response(ts)],
    ['https://cdn.example.test/private.m3u8', () => new Response(null, { status: 302, headers: { Location: 'https://127.0.0.1/secret.m3u8' } })],
    ['https://cdn.example.test/insecure.m3u8', () => new Response(null, { status: 302, headers: { Location: 'http://edge.example.test/master.m3u8' } })],
    ['https://cdn.example.test/local-link.m3u8', () => new Response('#EXTM3U\n#EXTINF:-1,Live\nhttps://localhost/seg.ts\n')],
  ]);
  const stub = { fetch: async url => routes.has(String(url)) ? routes.get(String(url))() : new Response('missing', { status: 404 }) };
  await withFetch(stub, async () => {
    const ok = {};
    assert.equal(await plays('https://i.mjh.nz/.r/demo.m3u8', ok), true);
    assert.equal(ok.reason, undefined);

    const privateReport = {};
    assert.equal(await plays('https://cdn.example.test/private.m3u8', privateReport), false);
    assert.equal(privateReport.reason, 'redirect');

    const insecureReport = {};
    assert.equal(await plays('https://cdn.example.test/insecure.m3u8', insecureReport), false);
    assert.equal(insecureReport.reason, 'redirect');

    const linkReport = {};
    assert.equal(await plays('https://cdn.example.test/local-link.m3u8', linkReport), false);
    assert.equal(linkReport.reason, 'unapproved-host');
  });
});
