import test from 'node:test';
import assert from 'node:assert/strict';
import directData from '../data/direct-tr.json' with { type: 'json' };
import worker from '../worker.mjs';
import {
  ROTATION_MS,
  STALE_MS,
  buildPool,
  buildStateIndex,
  channelStem,
  classifyGenres,
  cleanChannelName,
  inferHeight,
  namesKey,
  poolStatus,
  providerRates,
  qualityScore,
  rankCandidates,
  scoreCandidate,
  selectPool,
} from '../scripts/pool.mjs';

const call = async (path, env) => {
  const res = await worker.fetch(new Request('https://addon.test' + path), env);
  return { res, body: await res.json() };
};
const fakeEnv = state => ({
  CHECKS: { idFromName: () => ({}), get: () => ({ fetch: async () => new Response(JSON.stringify(state)) }) },
});
const now = 1_800_000_000_000;
const bucketMs = ROTATION_MS;
const baseBucket = bucketMs * 1000;

test('namesKey and genre classifier normalize Turkish names', () => {
  assert.equal(namesKey('TRT Çocuk'), 'trtcocuk');
  assert.equal(namesKey('İngilizce'), 'ingilizce');
  assert.deepEqual(classifyGenres('TRT Çocuk'), ['cocuk']);
  assert.deepEqual(classifyGenres('TRT Diyanet Çocuk'), ['cocuk']);
  assert.deepEqual(classifyGenres('TRT Müzik'), ['muzik']);
  assert.deepEqual(classifyGenres('Sinema TV 1001'), ['sinema']);
  assert.deepEqual(classifyGenres('TV 100'), ['haber']);
  assert.deepEqual(classifyGenres('TRT World'), ['haber', 'uluslararasi']);
  assert.deepEqual(classifyGenres('beIN SPORTS HABER'), ['spor', 'haber']);
  assert.deepEqual(classifyGenres('DMAX'), ['belgesel']);
  assert.deepEqual(classifyGenres('ATV'), ['genel']);
});

test('cleanChannelName and channelStem canonicalize provider spellings', () => {
  assert.equal(cleanChannelName('Kanal D (720p) [Geo-blocked]'), 'Kanal D');
  assert.equal(cleanChannelName('[Not 24/7] Kanal D'), '[Not 24/7] Kanal D');
  assert.equal(cleanChannelName('ATV HD (1)'), 'ATV');
  assert.equal(cleanChannelName('BEIN SPORTS 1 [LIVE DURING EVENTS ONLY] (7)'), 'BEIN SPORTS 1');
  assert.equal(cleanChannelName('CINEMAXIMUM 1 ʜᴅ (1)'), 'CINEMAXIMUM 1');
  assert.equal(cleanChannelName('BEIN SPORTS 1 50 FPS (1)'), 'BEIN SPORTS 1');
  assert.equal(cleanChannelName('TRT 4K (6)'), 'TRT 4K');
  assert.equal(channelStem('TRT Spor 2'), 'trtsporyildiz');
  assert.equal(channelStem('TRT Spor Yıldız'), 'trtsporyildiz');
  assert.equal(channelStem('TRT 2 Kültür & Sanat'), 'trt2');
  assert.equal(channelStem('TRT 3 / TBMM TV'), channelStem('TBMM TV'));
  assert.equal(channelStem('TRT 3'), channelStem('TBMM TV'));
  assert.equal(channelStem('NTV Haber'), 'ntv');
  assert.equal(channelStem('Al Zahra TV Turkish'), channelStem('Al-Zahra TV Turkic'));
  assert.equal(channelStem('Baby TV'), channelStem('BabyTV'));
  assert.equal(channelStem('KOCAELİTV'), channelStem('Kocaeli TV'));
  assert.equal(channelStem('ATV'), 'atv');
  assert.equal(channelStem('CNN T RK'), 'cnnturk');
  assert.equal(channelStem('TRT M Z K'), 'trtmuzik');
  assert.equal(channelStem('TRT OCUK'), 'trtcocuk');
  assert.equal(channelStem('HABERT RK'), 'haberturk');
  assert.equal(channelStem('M N KA GO'), 'minikago');
  assert.equal(channelStem('TRT 4K'), 'trt4k');
  assert.equal(channelStem('KANAL 360'), '360');
  assert.equal(channelStem('BEIN 1'), 'beinsports1');
  assert.equal(channelStem('NAT GEO WILD'), 'nationalgeographicwild');
  assert.equal(channelStem('EXXEN TV SPOR 1'), 'exxensports1');
});

test('inferHeight and qualityScore', () => {
  assert.equal(inferHeight('https://x.test/1080p/index.m3u8'), 1080);
  assert.equal(inferHeight('https://x.test/live/stream.m3u8', 'Direkt • 720p'), 720);
  assert.equal(inferHeight('https://x.test/live/stream.m3u8', '[4K] Demo'), 2160);
  assert.equal(inferHeight('https://x.test/live/stream.m3u8'), 0);
  assert.equal(inferHeight('https://x.test/1360/index.m3u8'), 0);
  assert.deepEqual([2160, 1080, 720, 576, 480, 360, 240, 0].map(qualityScore), [25, 25, 21, 17, 13, 8, 4, 12]);
});

test('buildPool merges direct, listing and group lanes under canonical keys', () => {
  const pool = buildPool({
    direct: [
      {
        id: 'asp:direct-trt1', name: 'TRT 1', poster: 'p1', backup: 'bk-trt1',
        sources: [
          { url: 'https://a.test/1.m3u8', provider: 'P', height: 1080 },
          { url: 'https://a.test/2.m3u8', provider: 'Q', height: 720 },
        ],
        page: 'https://page.test/trt1', rules: [['page.test', 'trt1']],
      },
      { id: 'asp:direct-trtspor', name: 'TRT Spor', sources: [{ url: 'https://a.test/3.m3u8', provider: 'P', height: 720 }] },
      { id: 'asp:direct-htspor', name: 'HT Spor', sources: [{ url: 'https://a.test/4.m3u8', provider: 'P', height: 720 }] },
    ],
    listings: [
      { slug: 'trt-1', name: 'TRT 1', feed: 'asp:direct-trt1', backup: 'bk-trt1', poster: 'lp' },
      { slug: 'ht-spor', name: 'HT Spor', feed: 'asp:direct-htspor', poster: 'pht' },
      { slug: 'a-spor', name: 'A Spor', backup: 'bk-aspor', poster: 'pa' },
      { slug: 'dmax', name: 'DMAX' },
    ],
    groups: [
      { name: 'TRT SPOR', backup: 'bk-trtspor', feed: 'asp:direct-trtspor' },
      { name: 'a spor', backup: 'bk-aspor' },
      { name: 'beIN SPORTS 1', backup: 'bk-bein1', poster: 'pb' },
      { name: 'EXXEN TV', backup: 'bk-exxen' },
    ],
    publisherSlugs: ['dmax', 'ht-spor'],
  });

  assert.equal(pool.channels.length, 7);
  assert.equal(pool.byKey.size, 7);
  assert.equal(new Set(pool.channels.map(c => c.key)).size, 7);
  assert.ok(pool.channels.every(c => c.lanes.direct.length || c.lanes.discover || c.lanes.publisher || c.lanes.tvvoo.length));

  const trt1 = pool.byKey.get('direct-trt1');
  assert.equal(trt1.name, 'TRT 1');
  assert.equal(trt1.origin, 'direct');
  assert.equal(trt1.poster, 'p1');
  assert.equal(trt1.listingSlug, 'trt-1');
  assert.equal(trt1.liveKey, 'direct-trt1');
  assert.deepEqual(trt1.genres, ['genel']);
  assert.equal(trt1.lanes.direct.length, 2);
  assert.deepEqual(trt1.lanes.tvvoo, ['bk-trt1']);
  assert.equal(trt1.lanes.discover.page, 'https://page.test/trt1');
  assert.deepEqual(trt1.lanes.discover.rules, [['page.test', 'trt1']]);
  assert.equal(trt1.backup, 'bk-trt1');
  assert.equal(trt1.sourceCount, 4);
  assert.equal(pool.byDirectId.get('asp:direct-trt1'), trt1);
  assert.equal(pool.byListingSlug.get('trt-1'), trt1);
  assert.equal(pool.byBackup.get('bk-trt1'), trt1);
  assert.equal(pool.byLiveKey.get('direct-trt1'), trt1);

  const ht = pool.byKey.get('direct-htspor');
  assert.equal(ht.poster, 'pht');
  assert.equal(ht.lanes.publisher, 'ht-spor');
  assert.equal(ht.listingSlug, 'ht-spor');
  assert.deepEqual(ht.genres, ['spor']);

  const aSpor = pool.byKey.get('ds-a-spor');
  assert.equal(aSpor.name, 'A Spor');
  assert.equal(aSpor.origin, 'listing');
  assert.equal(aSpor.poster, 'pa');
  assert.equal(aSpor.groupName, 'a spor');
  assert.equal(aSpor.liveKey, 'aspor');
  assert.deepEqual(aSpor.genres, ['spor']);
  assert.deepEqual(aSpor.lanes.tvvoo, ['bk-aspor']);
  assert.equal(aSpor.lanes.direct.length, 0);
  assert.equal(pool.byListingSlug.get('a-spor'), aSpor);
  assert.equal(pool.byBackup.get('bk-aspor'), aSpor);
  assert.equal(pool.byLiveKey.get('aspor'), aSpor);

  const dmax = pool.byKey.get('ds-dmax');
  assert.equal(dmax.name, 'DMAX');
  assert.equal(dmax.lanes.publisher, 'dmax');
  assert.deepEqual(dmax.genres, ['belgesel']);
  assert.equal(dmax.backup, null);

  const spor = pool.byKey.get('direct-trtspor');
  assert.equal(spor.groupName, 'TRT SPOR');
  assert.equal(spor.liveKey, 'direct-trtspor');
  assert.deepEqual(spor.lanes.tvvoo, ['bk-trtspor']);
  assert.equal(pool.byLiveKey.get('direct-trtspor'), spor);

  const bein = pool.byKey.get('g-beinsports1');
  assert.equal(bein.name, 'beIN SPORTS 1');
  assert.equal(bein.origin, 'group');
  assert.equal(bein.poster, 'pb');
  assert.equal(bein.directId, null);
  assert.equal(bein.liveKey, 'beinsports1');
  assert.deepEqual(bein.lanes.tvvoo, ['bk-bein1']);
  assert.equal(pool.byLiveKey.get('beinsports1'), bein);

  const exxen = pool.byKey.get('g-exxentv');
  assert.equal(exxen.name, 'EXXEN TV');
  assert.equal(exxen.backup, 'bk-exxen');
  assert.deepEqual(exxen.genres, ['genel']);

  assert.equal(pool.genres.find(g => g.id === 'spor').count, 4);
});

test('selectPool filters by genre id/name, search stem and skip', () => {
  const pool = buildPool({
    direct: [
      { id: 'asp:direct-trtcocuk', name: 'TRT Çocuk', sources: [{ url: 'https://a/1', provider: 'P', height: 720 }] },
      { id: 'asp:direct-trt1', name: 'TRT 1', sources: [{ url: 'https://a/2', provider: 'P', height: 720 }] },
      { id: 'asp:direct-trt2', name: 'TRT 2', sources: [{ url: 'https://a/3', provider: 'P', height: 720 }] },
      { id: 'asp:direct-trthaber', name: 'TRT Haber', sources: [{ url: 'https://a/4', provider: 'P', height: 720 }] },
      { id: 'asp:direct-atv', name: 'ATV', sources: [{ url: 'https://a/5', provider: 'P', height: 720 }] },
    ],
  });
  const keys = list => list.map(c => c.key);
  assert.deepEqual(keys(selectPool(pool, { genre: 'cocuk' })), ['direct-trtcocuk']);
  assert.deepEqual(keys(selectPool(pool, { genre: 'Çocuk' })), ['direct-trtcocuk']);
  assert.deepEqual(keys(selectPool(pool, { search: 'çocuk' })), ['direct-trtcocuk']);
  assert.deepEqual(new Set(keys(selectPool(pool, { search: 'TRT' }))), new Set(['direct-trtcocuk', 'direct-trt1', 'direct-trt2', 'direct-trthaber']));
  const genel = keys(selectPool(pool, { genre: 'Genel', search: 'trt' }));
  assert.equal(genel.length, 2);
  assert.ok(genel.includes('direct-trt1') && genel.includes('direct-trt2'));
  assert.deepEqual(keys(selectPool(pool, { genre: 'Genel', search: 'trt', skip: 1 })), genel.slice(1));
  assert.deepEqual(selectPool(pool, { genre: 'yok' }), []);
  assert.deepEqual(keys(selectPool(pool, { skip: 99 })), []);
});

test('scoreCandidate ranks health, quality, provider, latency and lane', () => {
  const rates = { P: 0.75 };
  const candidate = {
    url: 'https://x.test/a.m3u8', provider: 'P', height: 1080,
    failures: 0, checkedAt: now, latencyMs: 80, lane: 'direct',
  };
  const healthy = scoreCandidate(candidate, { now, rates });
  assert.equal(healthy.score, 96);
  assert.deepEqual(healthy.breakdown, { health: 45, quality: 25, provider: 11, latency: 10, lane: 5 });
  assert.equal(scoreCandidate({ ...candidate, latencyMs: null }, { now, rates }).breakdown.latency, 8);
  assert.equal(scoreCandidate({ ...candidate, failures: 1 }, { now, rates }).score, 65);
  assert.equal(scoreCandidate({ ...candidate, failures: 2 }, { now, rates }).score, 53);
  assert.equal(scoreCandidate({ ...candidate, failures: 3 }, { now, rates }).score, 45);
  assert.equal(scoreCandidate({ ...candidate, checkedAt: now - STALE_MS - 1 }, { now, rates }).score, 79);
  assert.equal(scoreCandidate({ url: 'https://x.test/b.m3u8', provider: 'P', height: 1080 }, { now, rates }).score, 79);
  assert.equal(scoreCandidate({ ...candidate, lane: 'publisher' }, { now, rates }).score, 95);
  assert.equal(scoreCandidate({ ...candidate, lane: 'tvvoo' }, { now, rates }).score, 93);
  assert.equal(scoreCandidate({ ...candidate, height: 240 }, { now, rates }).score, 75);
  assert.equal(scoreCandidate({ url: 'https://x.test/c.m3u8', provider: 'Yeni', height: 720, lane: 'direct' }, { now, rates }).breakdown.provider, 8);

  const latency = ms => scoreCandidate({ ...candidate, latencyMs: ms }, { now, rates }).breakdown.latency;
  assert.deepEqual([80, 150, 151, 300, 301, 600, 601, 1200, 1201, 2500, 2501].map(latency), [10, 10, 9, 9, 7, 7, 4, 4, 2, 2, 0]);

  const uncheckedDirect = scoreCandidate({ url: 'https://x.test/d.m3u8', provider: 'P', height: 1080, lane: 'direct' }, { now, rates });
  const uncheckedTvvoo = scoreCandidate({ url: 'https://x.test/e.m3u8', provider: 'P', height: 1080, lane: 'tvvoo' }, { now, rates });
  const checkedTvvoo = scoreCandidate({ ...candidate, lane: 'tvvoo' }, { now, rates });
  assert.ok(uncheckedDirect.score > uncheckedTvvoo.score);
  assert.ok(checkedTvvoo.score > uncheckedDirect.score);
  assert.ok(healthy.score > scoreCandidate({ ...candidate, height: 720 }, { now, rates }).score);
});

test('provider health index and Laplace-smoothed provider rates', () => {
  const state = {
    rows: {
      'asp:direct-a': {
        time: now - 1000,
        sources: [
          { url: 'u1', provider: 'P', failures: 0, check: { latencyMs: 120 } },
          { url: 'u2', provider: 'P', failures: 0, check: { latencyMs: 180 } },
          { url: 'u3', provider: 'P', failures: 1, check: { latencyMs: 900 } },
          { url: 'u4', provider: 'P', failures: 3, check: { latencyMs: 6500 } },
        ],
      },
      'asp:direct-b': {
        time: now - STALE_MS - 1,
        sources: [{ url: 'u5', provider: 'Q', failures: 0, check: { latencyMs: 50 } }],
      },
    },
  };
  const index = buildStateIndex(state, now);
  assert.equal(index.byUrl.get('u1').fresh, true);
  assert.equal(index.byUrl.get('u5').fresh, false);
  const rates = providerRates(state, now);
  assert.ok(Math.abs(rates.P - (2.5 + 1) / (4 + 2)) < 1e-12);
  assert.equal(rates.Q, undefined);
});

test('rankCandidates deduplicates, circuit-breaks and rotates score ties', () => {
  const rates = { P: 0.75 };
  const equal = Array.from({ length: 4 }, (_, i) => ({
    url: `https://x.test/${i}.m3u8`, provider: 'P', height: 720, failures: 0, checkedAt: baseBucket, latencyMs: 100, lane: 'direct',
  }));
  const order = (t, key = 'direct-demo') => rankCandidates(equal, { now: t, key, rates, bucketMs }).map(c => c.url);
  const first = order(baseBucket);
  assert.equal(first.length, 4);
  assert.deepEqual(order(baseBucket), first);
  assert.deepEqual(order(baseBucket + bucketMs - 1), first);
  const rotations = new Set(Array.from({ length: 4 }, (_, i) => order(baseBucket + i * bucketMs).join(',')));
  assert.equal(rotations.size, 4, 'four equal candidates should cycle through every rotation');
  assert.notDeepEqual(order(baseBucket + bucketMs), first);
  assert.deepEqual([...order(baseBucket + 4 * bucketMs)], first);
  assert.notDeepEqual(order(baseBucket, 'direct-other'), first);

  const mixed = [
    ...equal,
    { url: 'https://x.test/best.m3u8', provider: 'P', height: 1080, failures: 0, checkedAt: baseBucket, latencyMs: 80, lane: 'direct' },
  ];
  for (let i = 0; i < 4; i++) {
    const ranked = rankCandidates(mixed, { now: baseBucket + i * bucketMs, key: 'direct-demo', rates, bucketMs });
    assert.equal(ranked[0].url, 'https://x.test/best.m3u8');
    assert.equal(ranked.length, 5);
  }

  const deduped = rankCandidates([
    { url: 'https://x.test/dup.m3u8', provider: 'P', height: 480, failures: 2, checkedAt: baseBucket, latencyMs: 100, lane: 'direct' },
    { url: 'https://x.test/dup.m3u8', provider: 'P', height: 1080, failures: 0, checkedAt: baseBucket, latencyMs: 100, lane: 'direct' },
  ], { now: baseBucket, key: 'k', rates, bucketMs });
  assert.equal(deduped.length, 1);
  assert.equal(deduped[0].height, 1080);
  assert.equal(deduped[0].failures, 0);

  const dead = { url: 'https://x.test/dead.m3u8', provider: 'P', height: 1080, failures: 3, checkedAt: baseBucket, latencyMs: 6500, lane: 'direct' };
  const dead2 = { url: 'https://x.test/dead2.m3u8', provider: 'P', height: 720, failures: 4, checkedAt: baseBucket, latencyMs: 6500, lane: 'direct' };
  const weak = { url: 'https://x.test/weak.m3u8', provider: 'P', height: 240, failures: 0, checkedAt: baseBucket, latencyMs: 100, lane: 'direct' };
  assert.deepEqual(rankCandidates([dead, weak], { now: baseBucket, key: 'k', rates, bucketMs }).map(c => c.url), [weak.url]);
  assert.deepEqual(rankCandidates([dead, weak, dead2], { now: baseBucket, key: 'k', rates, bucketMs }).map(c => c.url), [weak.url]);
  assert.deepEqual(rankCandidates([dead, dead2], { now: baseBucket, key: 'k', rates, bucketMs }).map(c => c.url), [dead.url, dead2.url]);

  const lanePref = rankCandidates([
    { url: 'https://x.test/a.m3u8', provider: 'P', height: 1080, lane: 'tvvoo' },
    { url: 'https://x.test/b.m3u8', provider: 'P', height: 1080, lane: 'publisher' },
    { url: 'https://x.test/c.m3u8', provider: 'P', height: 1080, lane: 'direct' },
  ], { now: baseBucket, key: 'k', rates, bucketMs });
  assert.deepEqual(lanePref.map(c => c.lane), ['direct', 'publisher', 'tvvoo']);

  const verified = {
    url: 'https://x.test/verified-low.m3u8', provider: 'P', height: 240,
    failures: 0, checkedAt: baseBucket, latencyMs: 1000, lane: 'tvvoo',
  };
  const unchecked = {
    url: 'https://x.test/unchecked-hd.m3u8', provider: 'Q', height: 1080,
    lane: 'direct',
  };
  const healthFirst = rankCandidates([unchecked, verified], { now: baseBucket, key: 'k', rates: { P: 0.1, Q: 1 }, bucketMs });
  assert.deepEqual(healthFirst.map(c => c.url), [verified.url, unchecked.url]);
});

test('poolStatus reports lanes, genres, health and providers without leaking URLs', () => {
  const pool = buildPool({
    direct: [
      {
        id: 'asp:direct-a', name: 'A TV', backup: 'bk-a', poster: 'https://img.test/a.png',
        sources: [
          { url: 'https://secret.test/a/1080.m3u8', provider: 'P', height: 1080 },
          { url: 'https://secret.test/a/720.m3u8', provider: 'Q', height: 720 },
        ],
        page: 'https://secret.test/page', rules: [['secret.test', 'a']],
      },
      { id: 'asp:direct-b', name: 'B Spor', sources: [{ url: 'https://secret.test/b/720.m3u8', provider: 'P', height: 720 }] },
    ],
    listings: [{ slug: 'c', name: 'C Haber', backup: 'bk-c' }],
    groups: [{ name: 'D Spor', backup: 'bk-d' }],
    publisherSlugs: [],
  });
  const state = {
    updated: new Date(now - 5000).toISOString(),
    rows: {
      'asp:direct-a': {
        time: now - 1000,
        sources: [
          { url: 'https://secret.test/a/1080.m3u8', provider: 'P', height: 1080, failures: 0, check: { latencyMs: 90 } },
          { url: 'https://secret.test/a/720.m3u8', provider: 'Q', height: 720, failures: 3, check: { latencyMs: 6500 } },
        ],
      },
      'asp:direct-b': {
        time: now - 1000,
        sources: [{ url: 'https://secret.test/b/720.m3u8', provider: 'P', height: 720, failures: 1, check: { latencyMs: 500 } }],
      },
    },
  };
  const summary = poolStatus(pool, state, { now });
  assert.equal(summary.channels, 4);
  assert.equal(summary.lanes.direct.channels, 2);
  assert.equal(summary.lanes.direct.sources, 3);
  assert.equal(summary.lanes.discover.channels, 1);
  assert.equal(summary.lanes.publisher.channels, 0);
  assert.equal(summary.lanes.tvvoo.channels, 3);
  assert.deepEqual(summary.health.channels, { healthy: 1, degraded: 1, dead: 0, unchecked: 0, cold: 2 });
  assert.deepEqual(summary.health.sources, { healthy: 1, degraded: 1, dead: 1, unchecked: 0 });
  const p = summary.providers.find(x => x.provider === 'P');
  assert.deepEqual(p, {
    provider: 'P', channels: 2, sources: 2, checked: 2, healthy: 1, degraded: 1, dead: 0, unchecked: 0,
    avgLatencyMs: 90, reliability: 9.4,
  });
  const q = summary.providers.find(x => x.provider === 'Q');
  assert.equal(q.dead, 1);
  assert.equal(q.reliability, 5);
  assert.equal(summary.updated, state.updated);
  assert.equal(summary.rotationMs, ROTATION_MS);
  assert.equal(summary.channelsList, undefined);
  assert.equal(summary.genres.find(g => g.id === 'spor').channels, 2);
  assert.equal(summary.genres.find(g => g.id === 'haber').channels, 1);
  assert.ok(!/https?:|m3u8|"url"/i.test(JSON.stringify(summary)));

  const detailed = poolStatus(pool, state, { now, details: true });
  assert.equal(detailed.channelsList.length, 4);
  assert.ok(!/https?:|m3u8|"url"|secret/i.test(JSON.stringify(detailed)));
  const a = detailed.channelsList.find(c => c.key === 'direct-a');
  assert.deepEqual(a.lanes, { direct: 2, discover: true, publisher: false, service: 0, tvvoo: 1 });
  assert.deepEqual(a.sources.map(s => [s.provider, s.status, s.score]), [['P', 'healthy', 94], ['Q', 'dead', 35]]);
  assert.deepEqual(a.sources.map(s => s.failures), [0, 3]);
});

test('poolStatus reports unchecked channels separately from cold channels', () => {
  const uncheckedPool = buildPool({
    direct: [{ id: 'asp:direct-u', name: 'U TV', sources: [{ url: 'https://secret.test/u.m3u8', provider: 'P', height: 720 }] }],
  });
  const unchecked = poolStatus(uncheckedPool, { rows: {} }, { now });
  assert.deepEqual(unchecked.health.channels, { healthy: 0, degraded: 0, dead: 0, unchecked: 1, cold: 0 });
  assert.deepEqual(unchecked.health.sources, { healthy: 0, degraded: 0, dead: 0, unchecked: 1 });

  const coldPool = buildPool({ groups: [{ name: 'Cold TV', backup: 'bk-cold' }] });
  const cold = poolStatus(coldPool, { rows: {} }, { now });
  assert.deepEqual(cold.health.channels, { healthy: 0, degraded: 0, dead: 0, unchecked: 0, cold: 1 });
});

test('real data pool covers every direct channel and merges known aliases', async () => {
  const { res, body } = await call('/pool-status.json?details=1');
  assert.equal(res.status, 200);
  assert.match(res.headers.get('content-type'), /application\/json/);
  const list = body.channelsList;
  assert.equal(list.length, body.channels);
  assert.equal(new Set(list.map(c => c.key)).size, list.length);
  assert.ok(list.length > directData.length);
  const byKey = new Map(list.map(c => [c.key, c]));
  for (const channel of directData) {
    const key = 'direct-' + channel.id.slice('asp:direct-'.length);
    const entry = byKey.get(key);
    assert.ok(entry, `missing pool entry for ${channel.id}`);
    assert.equal(entry.name, channel.name);
    assert.ok(entry.lanes.direct >= channel.sources.length || entry.lanes.direct > 0);
    assert.ok(entry.sources.some(s => s.lane === 'direct'));
  }
  assert.ok(list.every(c => c.lanes.direct || c.lanes.discover || c.lanes.publisher || c.lanes.tvvoo));

  const trt1 = byKey.get('direct-trt1');
  assert.equal(trt1.name, 'TRT 1');
  assert.equal(trt1.origin, 'direct');
  assert.ok(trt1.lanes.direct >= 2);
  assert.equal(trt1.lanes.tvvoo, 1);

  const trtSpor = byKey.get('direct-trtspor');
  assert.equal(trtSpor.origin, 'direct');
  assert.ok(trtSpor.lanes.direct >= 1);
  assert.equal(trtSpor.lanes.tvvoo, 1);

  const aSpor = byKey.get('ds-a-spor');
  assert.equal(aSpor.name, 'A Spor');
  assert.equal(aSpor.origin, 'listing');
  assert.equal(aSpor.lanes.direct, 0);
  assert.equal(aSpor.lanes.tvvoo, 1);
  assert.ok(aSpor.genres.includes('spor'));

  const ht = byKey.get('direct-htspor');
  assert.equal(ht.origin, 'direct');
  assert.equal(ht.lanes.publisher, true);
  assert.equal(ht.lanes.tvvoo, 1);

  const dmax = byKey.get('ds-dmax');
  assert.equal(dmax.origin, 'listing');
  assert.equal(dmax.lanes.publisher, true);
  assert.equal(dmax.lanes.tvvoo, 0);
  assert.ok(dmax.genres.includes('belgesel'));

  const showmax = byKey.get('ds-showmax');
  assert.equal(showmax.lanes.publisher, true);
  assert.equal(showmax.lanes.tvvoo, 1);
  assert.ok(showmax.genres.includes('sinema'));

  const bein = byKey.get('g-beinsports1');
  assert.equal(bein.origin, 'group');
  assert.equal(bein.lanes.tvvoo, 1);
  assert.ok(bein.genres.includes('spor'));

  assert.equal(byKey.get('g-exxentv').origin, 'group');
  assert.ok(body.lanes.discover.channels > 0);
  assert.equal(body.lanes.publisher.channels, 4);
  assert.ok(body.lanes.tvvoo.channels > directData.filter(c => c.backup).length);
  assert.ok(body.providers.some(p => p.provider === 'IPTV-org' && p.sources > 0));
  assert.ok(body.genres.some(g => g.id === 'spor' && g.channels > 0));
  assert.ok(!/https?:|m3u8|www\.|"url"/i.test(JSON.stringify(body)));
});

test('worker exposes the pool catalog, meta and status endpoints', async () => {
  const manifest = await call('/manifest.json');
  assert.equal(manifest.body.catalogs.length, 1);
  const menu = manifest.body.catalogs[0];
  assert.equal(menu.id, 'asp-pool');
  assert.equal(menu.name, 'ARMAGEDDON LIVE');
  assert.equal(menu.type, 'tv');
  assert.deepEqual(menu.extra.slice(0, 2), [{ name: 'search' }, { name: 'skip' }]);
  const genreExtra = menu.extra.find(e => e.name === 'genre');
  assert.ok(genreExtra.options.includes('Spor'));
  assert.ok(genreExtra.options.includes('Haber'));
  assert.ok(genreExtra.options.includes('Çocuk'));

  const altManifest = await call('/tvvoo/manifest.json');
  assert.ok(altManifest.body.idPrefixes.includes('vavoo_'));
  assert.equal(altManifest.body.id, manifest.body.id);
  assert.deepEqual(altManifest.body.catalogs.map(c => c.id), ['asp-pool']);

  const all = await call('/catalog/tv/asp-pool.json');
  assert.ok(all.body.metas.length > directData.length);
  assert.ok(all.body.metas.every(m => m.id.startsWith('asp:pool:') && m.type === 'tv' && m.name));
  assert.equal(new Set(all.body.metas.map(m => m.id)).size, all.body.metas.length);
  assert.ok(all.body.metas.some(m => m.id === 'asp:pool:direct-trt1' && m.name === 'TRT 1' && m.poster));

  const alt = await call('/tvvoo/catalog/tv/asp-pool.json');
  assert.ok(alt.body.metas.length === all.body.metas.length);
  assert.ok(alt.body.metas.every(m => m.id.startsWith('vavoo_pool_')));
  assert.ok(alt.body.metas.some(m => m.id === 'vavoo_pool_direct-trt1'));

  const sport = await call('/catalog/tv/asp-pool/genre=Spor&skip=0.json');
  assert.ok(sport.body.metas.length > 0);
  assert.ok(sport.body.metas.length < all.body.metas.length);
  assert.ok(sport.body.metas.some(m => m.name === 'TRT Spor'));
  const sportQuery = await call('/catalog/tv/asp-pool.json?genre=Spor&skip=0');
  assert.deepEqual(sportQuery.body.metas, sport.body.metas);
  const altSport = await call('/tvvoo/catalog/tv/asp-pool/genre=Spor.json');
  assert.ok(altSport.body.metas.length === sport.body.metas.length);
  assert.ok(altSport.body.metas.every(m => m.id.startsWith('vavoo_pool_')));
  const search = await call('/catalog/tv/asp-pool/search=trt.json');
  assert.ok(search.body.metas.length > 0);
  assert.ok(search.body.metas.every(m => namesKey(m.name).includes('trt')));
  const combined = await call('/catalog/tv/asp-pool/search=trt&skip=1.json');
  assert.deepEqual(combined.body.metas, search.body.metas.slice(1));
  const empty = await call('/catalog/tv/asp-pool/genre=yok.json');
  assert.deepEqual(empty.body.metas, []);
  const badSkip = await call('/catalog/tv/asp-pool/skip=-2.json');
  assert.deepEqual(badSkip.body.metas, []);

  const meta = await call('/meta/tv/' + encodeURIComponent('asp:pool:direct-htspor') + '.json');
  assert.equal(meta.res.status, 200);
  assert.equal(meta.body.meta.id, 'asp:pool:direct-htspor');
  assert.equal(meta.body.meta.name, 'HT Spor');
  assert.ok(meta.body.meta.genres.includes('Spor'));
  assert.equal(meta.body.meta.videos[0].id, 'asp:pool:direct-htspor');

  const altMeta = await call('/tvvoo/meta/tv/' + encodeURIComponent('vavoo_pool_direct-htspor') + '.json');
  assert.equal(altMeta.res.status, 200);
  assert.equal(altMeta.body.meta.id, 'vavoo_pool_direct-htspor');
  assert.equal(altMeta.body.meta.name, 'HT Spor');

  const missing = await call('/meta/tv/' + encodeURIComponent('asp:pool:nope') + '.json');
  assert.equal(missing.res.status, 404);

  const status = await call('/pool-status.json');
  assert.equal(status.res.status, 200);
  assert.equal(status.body.channels, all.body.metas.length);
  assert.equal(status.body.channelsList, undefined);
  assert.ok(!/https?:|m3u8|"url"/i.test(JSON.stringify(status.body)));

  const combinedStatus = await call('/status.json');
  assert.equal(combinedStatus.res.status, 200);
  assert.equal(combinedStatus.body.status, 'ok');
  assert.equal(combinedStatus.body.pool.channels, all.body.metas.length);
  assert.equal(combinedStatus.body.health.channels, all.body.metas.length);
  assert.equal(combinedStatus.body.health.pool.channels, all.body.metas.length);
  assert.ok(!/https?:|m3u8|"url"/i.test(JSON.stringify(combinedStatus.body)));

  const health = await call('/health');
  assert.equal(health.body.status, 'ok');
  assert.equal(health.body.channels, all.body.metas.length);
  assert.equal(health.body.pool.channels, all.body.metas.length);
  assert.ok(health.body.pool.providers >= 10);
});

test('worker resolves pool streams with health-aware ordering and keeps legacy routes working', async () => {
  const urlA = 'https://edge.taksimbilisim.com/ftvturk/bant1/playlist.m3u8';
  const urlB = 'https://edge2.taksimbilisim.com:443/ftvturk/bant1/chunks.m3u8';
  const makeState = (failuresA, failuresB, latencyA = 90, latencyB = 170) => ({
    updated: new Date().toISOString(),
    rows: {
      'asp:direct-fortunatv': {
        time: Date.now(),
        sources: [
          { url: urlA, provider: 'IPTV-org', height: 1080, failures: failuresA, check: { step: 1, latencyMs: latencyA } },
          { url: urlB, provider: 'Yedek • 1080p', height: 1080, failures: failuresB, check: { step: 1, latencyMs: latencyB } },
        ],
      },
    },
  });
  const stream = async (id, state) => {
    const { res, body } = await call('/stream/tv/' + encodeURIComponent(id) + '.json', fakeEnv(state));
    assert.equal(res.status, 200);
    return { res, body };
  };

  const degradedA = await stream('asp:pool:direct-fortunatv', makeState(2, 0));
  assert.equal(degradedA.res.headers.get('x-source-status'), 'none');
  assert.equal(degradedA.body.cacheMaxAge, 0);
  assert.equal(degradedA.body.staleRevalidate, 0);
  assert.equal(degradedA.body.staleError, 0);
  assert.deepEqual(degradedA.body.streams.map(s => s.url), [urlB, urlA]);
  assert.equal(degradedA.body.streams[0].name, 'Direkt • Yedek • 1080p');
  assert.equal(degradedA.body.streams[1].name, 'Direkt • IPTV-org • 1080p');
  assert.ok(degradedA.body.streams.every(s => s.title === 'Fortuna TV' && s.behaviorHints.isLive === true));

  const degradedB = await stream('asp:pool:direct-fortunatv', makeState(0, 2));
  assert.deepEqual(degradedB.body.streams.map(s => s.url), [urlA, urlB]);

  const oneDead = await stream('asp:pool:direct-fortunatv', makeState(3, 0));
  assert.deepEqual(oneDead.body.streams.map(s => s.url), [urlB]);

  const bothDead = await stream('asp:pool:direct-fortunatv', makeState(3, 3));
  assert.equal(bothDead.body.streams.length, 2);
  assert.deepEqual(new Set(bothDead.body.streams.map(s => s.url)), new Set([urlA, urlB]));

  const legacyDead = await stream('asp:direct-fortunatv', makeState(3, 0));
  assert.deepEqual(legacyDead.body.streams.map(s => s.url), [urlB]);

  const legacy = await stream('asp:direct-fortunatv', makeState(0, 2));
  assert.deepEqual(legacy.body.streams.map(s => s.url), [urlA, urlB]);
  assert.equal(legacy.body.streams[0].name, 'Direkt • IPTV-org • 1080p');
  assert.equal(legacy.res.headers.get('x-source-status'), 'none');

  const fresh = await stream('asp:pool:direct-fortunatv', makeState(0, 0));
  assert.equal(fresh.body.streams.length, 2);
  assert.deepEqual(new Set(fresh.body.streams.map(s => s.url)), new Set([urlA, urlB]));

  const cold = await stream('asp:pool:direct-fortunatv', { rows: {} });
  assert.equal(cold.body.streams.length, 2);

  const listed = await call('/catalog/tv/asp-direct/search=fortuna.json');
  assert.deepEqual(listed.body.metas.map(m => m.id), ['asp:pool:direct-fortunatv']);
  const legacyPool = await call('/catalog/tv/asp-live.json');
  assert.ok(legacyPool.body.metas.length > directData.length);
  assert.ok(legacyPool.body.metas.every(m => m.id.startsWith('asp:pool:')));
  const liveShelf = await call('/catalog/tv/live-sports.json');
  assert.deepEqual(liveShelf.body.metas.map(m => m.id), legacyPool.body.metas.map(m => m.id));
  const dsCatalog = await call('/catalog/tv/dsmart-go.json');
  assert.deepEqual(dsCatalog.body.metas.map(m => m.id), legacyPool.body.metas.map(m => m.id));
  const oldMeta = await call('/meta/tv/' + encodeURIComponent('asp:direct-trt1') + '.json');
  assert.equal(oldMeta.res.status, 200);
  assert.equal(oldMeta.body.meta.id, 'asp:direct-trt1');
  const liveMeta = await call('/meta/tv/' + encodeURIComponent('asp:live:direct-trtspor') + '.json');
  assert.equal(liveMeta.res.status, 200);
  assert.equal(liveMeta.body.meta.id, 'asp:live:direct-trtspor');
  assert.equal(liveMeta.body.meta.name, 'TRT Spor');
  const dsMeta = await call('/meta/tv/' + encodeURIComponent('asp:ds:trt-1') + '.json');
  assert.equal(dsMeta.res.status, 200);
  assert.equal(dsMeta.body.meta.id, 'asp:ds:trt-1');
  const backupMeta = await call('/meta/tv/' + encodeURIComponent('asp:vavoo_TRT%201|group:tr') + '.json');
  assert.equal(backupMeta.res.status, 200);
  assert.equal(backupMeta.body.meta.id, 'asp:vavoo_TRT%201|group:tr');
  assert.equal(backupMeta.body.meta.name, 'TRT 1');
  const legacyAlt = await call('/tvvoo/catalog/tv/asp-direct.json');
  assert.ok(legacyAlt.body.metas.length > directData.length);
  assert.ok(legacyAlt.body.metas.every(m => m.id.startsWith('vavoo_pool_')));
});

test('pool streams resolve TvVoo and publisher lanes with mocked fetch', async () => {
  const originalFetch = globalThis.fetch;
  const requests = [];
  try {
    globalThis.fetch = async (url, options) => {
      requests.push(String(url));
      if (String(url).startsWith('https://tvvoo.stremio-italia.eu/stream/tv/')) {
        return new Response(JSON.stringify({
          streams: [
            { name: 'Vavoo', title: '[⚡] TRT 1 (720p)', url: 'https://tv.test/a.m3u8' },
            { name: 'NoFreeze', title: 'TRT 1', url: 'https://tv.test/b.m3u8' },
            { name: 'External', title: 'TRT 1', url: 'https://tv.test/ext.m3u8', externalUrl: 'https://elsewhere.test' },
            { name: 'Bad', title: 'TRT 1', url: 'ftp://tv.test/bad' },
          ],
        }), { status: 200, headers: { 'Content-Type': 'application/json' } });
      }
      if (String(url) === 'https://www.dmax.com.tr/canli-izle') {
        return new Response('<html><video><source src="https://dogus.daioncdn.net/dmax/dmax.m3u8?token=abc"></video></html>', { status: 200 });
      }
      throw new TypeError('unexpected fetch ' + url);
    };

    const tv = await call('/stream/tv/' + encodeURIComponent('asp:pool:direct-trt1') + '.json', fakeEnv({ rows: {} }));
    assert.equal(tv.res.status, 200);
    assert.equal(tv.res.headers.get('x-source-status'), '200-4');
    assert.deepEqual(tv.body.streams.map(s => s.url), [
      'https://tv-trt1.medya.trt.com.tr/master_720.m3u8',
      'https://tv.test/a.m3u8',
      'https://tv.test/b.m3u8',
      'https://tv-trt1.medya.trt.com.tr/master.m3u8',
    ]);
    assert.equal(tv.body.streams[0].name, 'Direkt • Yedek • 720p');
    assert.deepEqual(tv.body.streams[1], { name: 'Vavoo', title: '[⚡] TRT 1 (720p)', url: 'https://tv.test/a.m3u8' });
    assert.equal(tv.body.streams[2].name, 'NoFreeze');
    assert.equal(tv.body.streams[3].name, 'Direkt • IPTV-org • 360p');
    assert.equal(requests.length, 1);
    assert.equal(
      decodeURIComponent(requests[0]),
      'https://tvvoo.stremio-italia.eu/stream/tv/vavoo_TRT%201|group:tr.json',
    );

    requests.length = 0;
    const pub = await call('/stream/tv/' + encodeURIComponent('asp:pool:ds-dmax') + '.json', fakeEnv({ rows: {} }));
    assert.equal(pub.res.status, 200);
    assert.equal(pub.res.headers.get('x-source-status'), 'none');
    assert.deepEqual(pub.body.streams, [{
      name: 'Direkt • Yayıncı',
      title: 'DMAX',
      url: 'https://dogus.daioncdn.net/dmax/dmax.m3u8?token=abc',
      behaviorHints: { isLive: true },
    }]);
    assert.deepEqual(requests, ['https://www.dmax.com.tr/canli-izle']);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('public news feeds use direct lanes, merge aliases and deduplicate service URLs', async () => {
  const newChannels = directData.filter(c => ['asp:direct-nhkworldjapan', 'asp:direct-cbsnews', 'asp:direct-dwenglish', 'asp:direct-euronewsen'].includes(c.id));
  assert.equal(newChannels.length, 4);
  const aliases = { 'NHK World-Japan': 'NHK English', 'CBS News 24/7': 'CBS News', 'DW English': 'DW English', 'Euronews English': 'Euronews EN' };
  const channels = newChannels.map(c => ({
    name: aliases[c.name],
    sources: [{ ...c.sources[0] }],
  }));
  const pool = buildPool({ direct: newChannels, services: [{ id: 'fixture', channels }] });
  assert.equal(pool.channels.length, 4);
  assert.ok(pool.channels.every(c => c.lanes.direct.length === 1 && c.lanes.service.length === 0 && c.genres.includes('haber')));
  assert.equal(channelStem('NHK World'), channelStem('NHK World-Japan'));
  assert.equal(channelStem('CBS News 24/7'), channelStem('CBS News'));
  for (const channel of newChannels) {
    const source = new URL(channel.sources[0].url);
    assert.equal(source.protocol, 'https:');
    assert.equal(source.search, '');
    assert.equal(source.username, '');
    assert.equal(source.password, '');
    const id = channel.id.replace('asp:', 'asp:pool:');
    const meta = await call('/meta/tv/' + encodeURIComponent(id) + '.json');
    assert.equal(meta.res.status, 200);
    assert.equal(meta.body.meta.name, channel.name);
    const stream = await call('/stream/tv/' + encodeURIComponent(id) + '.json');
    assert.equal(stream.res.status, 200);
    assert.ok(stream.body.streams.some(s => s.url === source.href));
  }
});

test('CGTN English backup stays in its existing canonical channel', async () => {
  const channel = directData.find(c => c.id === 'asp:direct-cgtnen');
  assert.equal(channel.sources.length, 2);
  const pool = buildPool({ direct: [channel], services: [{
    id: 'fixture', channels: [{ name: 'CGTN NEWS', sources: [channel.sources[1]] }],
  }] });
  assert.equal(pool.channels.length, 1);
  assert.equal(pool.channels[0].lanes.direct.length, 2);
  assert.equal(pool.channels[0].lanes.service.length, 0);
  const stream = await call('/stream/tv/' + encodeURIComponent('asp:pool:direct-cgtnen') + '.json');
  assert.equal(stream.res.status, 200);
  assert.ok(channel.sources.every(s => stream.body.streams.some(x => x.url === s.url)));
});

test('additional public feeds are routed directly without mixing distinct news channels', async () => {
  const expected = ['bloombergtvplus','bloombergoriginals','livenowfox','nbcnewsnow','arirangworld'];
  const channels = expected.map(id => directData.find(c => c.id === 'asp:direct-' + id));
  assert.ok(channels.every(Boolean));
  assert.equal(new Set(channels.map(c => channelStem(c.name))).size, expected.length);
  assert.notEqual(channelStem('LiveNOW from FOX'), channelStem('Fox News'));
  assert.notEqual(channelStem('Bloomberg TV+'), channelStem('Bloomberg Europe'));
  assert.notEqual(channelStem('NBC News NOW'), channelStem('NBC'));
  assert.equal(channelStem('Bloomberg EU'), channelStem('Bloomberg Europe'));
  assert.equal(channelStem('LiveNOW FOX'), channelStem('LiveNOW from FOX'));
  for (const c of channels) {
    const url = new URL(c.sources[0].url);
    assert.equal(url.protocol, 'https:');
    assert.equal(url.search, '');
    assert.equal(url.username, '');
    assert.equal(url.password, '');
    const {body: meta, res: mr} = await call('/meta/tv/' + encodeURIComponent(c.id.replace('asp:', 'asp:pool:')) + '.json');
    assert.equal(mr.status, 200);
    assert.ok(meta.meta.genres.includes('Haber'));
    const {body: stream, res: sr} = await call('/stream/tv/' + encodeURIComponent(c.id.replace('asp:', 'asp:pool:')) + '.json');
    assert.equal(sr.status, 200);
    assert.ok(stream.streams.some(s => s.url === url.href));
  }
});

test('Teve2 keeps the alternate CDN source on the existing direct channel', async () => {
  const channel = directData.find(c => c.id === 'asp:direct-teve2');
  const backup = channel.sources.find(s => s.provider === 'Yayıncı • ERCdn');
  assert.ok(backup);
  assert.equal(new URL(backup.url).search, '');
  const pool = buildPool({direct: [channel]});
  assert.equal(pool.channels.length, 1);
  assert.equal(pool.channels[0].lanes.direct.length, channel.sources.length);
  const stream = await call('/stream/tv/' + encodeURIComponent('asp:pool:direct-teve2') + '.json');
  assert.equal(stream.res.status, 200);
  assert.ok(stream.body.streams.some(s => s.url === backup.url));
});

test('Gopsen TV routes only its explicitly published IPTV endpoint', async () => {
  const channel = directData.find(c => c.id === 'asp:direct-gopsentv');
  assert.ok(channel);
  assert.equal(channel.sources.length, 1);
  const url = new URL(channel.sources[0].url);
  assert.equal(url.href, 'https://canli.gopsentv.com:3604/hybrid/play.m3u8');
  assert.equal(url.username, '');
  assert.equal(url.password, '');
  assert.equal(url.search, '');
  assert.equal(channel.sourceEvidence, 'https://www.gopsentv.com/gopsentv-artik-iptv-lerde/1202/');
  const pool = buildPool({direct: [channel]});
  assert.equal(pool.channels.length, 1);
  assert.equal(pool.channels[0].lanes.direct.length, 1);
  const originalFetch = globalThis.fetch;
  try {
    globalThis.fetch = async () => { throw new Error('Unexpected external request in route test'); };
    const meta = await call('/meta/tv/' + encodeURIComponent('asp:pool:direct-gopsentv') + '.json', fakeEnv({rows: {}}));
    assert.equal(meta.res.status, 200);
    assert.equal(meta.body.meta.name, 'Göpsen TV');
    const stream = await call('/stream/tv/' + encodeURIComponent('asp:pool:direct-gopsentv') + '.json', fakeEnv({rows: {}}));
    assert.equal(stream.res.status, 200);
    assert.equal(stream.body.streams.length, 1);
    assert.equal(stream.body.streams[0].url, url.href);
  } finally {
    globalThis.fetch = originalFetch;
  }
});
