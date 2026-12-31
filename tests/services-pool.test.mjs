import test from 'node:test';
import assert from 'node:assert/strict';
import worker from '../worker.mjs';
import { buildPool, poolStatus, scoreCandidate } from '../scripts/pool.mjs';

const now = 1_800_000_000_000;

test('service lane merges by name stem, dedupes URLs, keeps metadata and scores below direct', () => {
  const pool = buildPool({
    direct: [{
      id: 'asp:direct-trt1', name: 'TRT 1', poster: 'https://direct.test/trt1.png',
      sources: [{ url: 'https://direct.test/trt1.m3u8', provider: 'P', height: 1080 }],
    }],
    groups: [{ name: 'TRT SPOR', backup: 'bk-trtspor' }],
    services: [{
      id: 'svc-a', name: 'Servis A',
      channels: [
        {
          key: 'trt1', name: 'TRT 1 HD', poster: 'https://svc.test/trt1.png', genres: ['haber'],
          sources: [
            { url: 'https://direct.test/trt1.m3u8', provider: 'Servis A', height: 1080 },
            { url: 'https://svc.test/trt1.m3u8', provider: 'Servis A', height: 720 },
          ],
        },
        {
          key: 'trtspor', name: 'TRT Spor', genres: ['spor'],
          sources: [{ url: 'https://svc.test/trtspor.m3u8', provider: 'Servis A', height: 1080 }],
        },
        {
          key: 'yeni', name: 'Yeni Kanal', poster: 'https://svc.test/yeni.png', genres: ['belgesel'],
          sources: [{ url: 'https://svc.test/yeni.m3u8', provider: 'Servis B', height: 1080 }],
        },
        { key: 'bos', name: 'Boş Kanal', sources: [] },
      ],
    }],
  });

  assert.equal(pool.channels.length, 3);
  const trt1 = pool.byKey.get('direct-trt1');
  assert.equal(trt1.origin, 'direct');
  assert.equal(trt1.poster, 'https://direct.test/trt1.png');
  assert.deepEqual(trt1.genres, ['haber']);
  assert.equal(trt1.lanes.service.length, 1, 'duplicate direct URL is not added to service lane');
  assert.equal(trt1.lanes.service[0].url, 'https://svc.test/trt1.m3u8');
  assert.equal(trt1.lanes.service[0].service, 'svc-a');
  assert.equal(trt1.sourceCount, 2);

  const spor = pool.byKey.get('g-trtspor');
  assert.equal(spor.origin, 'group');
  assert.equal(spor.lanes.service.length, 1);
  assert.equal(spor.lanes.service[0].provider, 'Servis A');

  const yeni = pool.byKey.get('svc-yenikanal');
  assert.ok(yeni);
  assert.equal(yeni.origin, 'service');
  assert.equal(yeni.name, 'Yeni Kanal');
  assert.equal(yeni.poster, 'https://svc.test/yeni.png');
  assert.deepEqual(yeni.genres, ['belgesel']);
  assert.equal(yeni.lanes.service[0].provider, 'Servis B');
  assert.equal(pool.byKey.has('svc-bos'), false);
  assert.equal(pool.genres.find(g => g.id === 'spor').count, 1);
  assert.equal(pool.genres.find(g => g.id === 'haber').count, 1);

  const serviceScore = scoreCandidate({
    url: 'https://svc.test/a.m3u8', provider: 'P', height: 1080, failures: 0, checkedAt: now, latencyMs: 80, lane: 'service',
  }, { now, rates: { P: 0.75 } });
  assert.equal(serviceScore.score, 94);
  assert.deepEqual(serviceScore.breakdown, { health: 45, quality: 25, provider: 11, latency: 10, lane: 3 });
});

test('poolStatus reports service lanes, health and refresh metadata without URLs', () => {
  const pool = buildPool({
    direct: [{ id: 'asp:direct-a', name: 'A TV', sources: [{ url: 'https://direct.test/a.m3u8', provider: 'P', height: 720 }] }],
    services: [{
      id: 'svc-a', name: 'Servis A',
      channels: [
        { key: 'a', name: 'A TV', genres: ['haber'], sources: [{ url: 'https://svc.test/a.m3u8', provider: 'Servis A', height: 1080 }] },
        { key: 'b', name: 'B Spor', genres: ['spor'], sources: [
          { url: 'https://svc.test/b1.m3u8', provider: 'Servis A', height: 1080 },
          { url: 'https://svc.test/b2.m3u8', provider: 'Servis A', height: 720 },
        ] },
      ],
    }],
  });
  const state = {
    updated: new Date(now - 5000).toISOString(),
    serviceUpdated: new Date(now - 2000).toISOString(),
    serviceRefresh: {
      refreshedAt: now - 10000,
      checkedAt: now - 1000,
      batchSize: 8,
      providers: {
        'svc-a': { id: 'svc-a', name: 'Servis A', ok: true, error: null, channels: 2, sources: 3, fetchedAt: now - 10000, updatedAt: null, warnings: ['http-503'] },
      },
    },
    rows: {
      'svc:svc-a:a': {
        time: now - 1000,
        sources: [{ url: 'https://svc.test/a.m3u8', provider: 'Servis A', height: 1080, failures: 0, check: { latencyMs: 120 } }],
      },
      'svc:svc-a:b': {
        time: now - 1000,
        sources: [
          { url: 'https://svc.test/b1.m3u8', provider: 'Servis A', height: 1080, failures: 0, check: { latencyMs: 180 } },
          { url: 'https://svc.test/b2.m3u8', provider: 'Servis A', height: 720, failures: 3, check: { latencyMs: 6000 } },
        ],
      },
    },
  };
  const summary = poolStatus(pool, state, { now });
  assert.equal(summary.channels, 2);
  assert.deepEqual(summary.lanes.service, { channels: 2, sources: 3 });
  assert.equal(summary.lanes.direct.channels, 1);
  assert.equal(summary.health.sources.healthy, 2);
  assert.equal(summary.health.sources.dead, 1);
  assert.equal(summary.health.channels.healthy, 2);
  const svcProvider = summary.providers.find(p => p.provider === 'Servis A');
  assert.equal(svcProvider.sources, 3);
  assert.equal(svcProvider.healthy, 2);
  assert.equal(svcProvider.dead, 1);
  assert.equal(svcProvider.avgLatencyMs, 150);
  assert.equal(summary.services.updated, state.serviceUpdated);
  assert.equal(summary.services.refreshedAt, new Date(now - 10000).toISOString());
  assert.equal(summary.services.checkedAt, new Date(now - 1000).toISOString());
  assert.equal(summary.services.batchSize, 8);
  assert.deepEqual(summary.services.providers, [{
    id: 'svc-a', name: 'Servis A', ok: true, error: null, channels: 2, sources: 3,
    fetchedAt: new Date(now - 10000).toISOString(), updatedAt: null, warnings: 1,
  }]);
  assert.ok(!/https?:|m3u8|"url"|svc\.test/i.test(JSON.stringify(summary)));

  const detailed = poolStatus(pool, state, { now, details: true });
  const b = detailed.channelsList.find(c => c.key === 'svc-bspor');
  assert.equal(b.origin, 'service');
  assert.equal(b.lanes.service, 2);
  assert.deepEqual(b.sources.map(s => [s.lane, s.status, s.score]), [['service', 'healthy', 91], ['service', 'dead', 37]]);
  assert.ok(!/https?:|m3u8|"url"|svc\.test/i.test(JSON.stringify(detailed)));
});

function splitEnv(monitor, sources) {
  return {
    CHECKS: {
      idFromName: name => name,
      get: id => ({
        fetch: async () => {
          if (id === 'sources-v1') return new Response(JSON.stringify(sources || { services: [], rows: {}, refresh: null }));
          return new Response(JSON.stringify(monitor || { rows: {} }));
        },
      }),
    },
  };
}
const call = async (path, env) => {
  const res = await worker.fetch(new Request('https://addon.test' + path), env);
  return { res, body: await res.json() };
};

test('worker dynamically merges services into catalog, meta, stream, status and health', async () => {
  const t = Date.now();
  const monitor = {
    updated: new Date(t - 5000).toISOString(),
    rows: {
      'asp:direct-trt1': {
        time: t, sources: [{ url: 'https://direct.test/trt1.m3u8', provider: 'P', height: 1080, failures: 0, check: { latencyMs: 100 } }],
      },
    },
  };
  const sources = {
    updated: new Date(t - 1000).toISOString(),
    version: 2,
    refresh: {
      refreshedAt: t - 2000, checkedAt: t - 1000, batchSize: 8,
      providers: { 'iptv-nexus': { id: 'iptv-nexus', name: 'IPTV Nexus', ok: true, error: null, channels: 2, sources: 4, fetchedAt: t - 2000, updatedAt: null, warnings: [] } },
    },
    services: [{
      id: 'iptv-nexus', name: 'IPTV Nexus', homepage: 'https://nexus.test', fetchedAt: t - 2000, updatedAt: null,
      channels: [
        {
          key: 'trt1', name: 'TRT 1', poster: 'https://logo.test/trt1.png', genres: ['haber'],
          sources: [
            { url: 'https://svc.test/trt1-hd.m3u8', provider: 'IPTV Nexus', height: 1080 },
            { url: 'https://svc.test/trt1-sd.m3u8', provider: 'IPTV Nexus', height: 480 },
          ],
        },
        {
          key: 'ozelkanal', name: 'Özel Kanal', poster: 'https://logo.test/ozel.png', genres: ['belgesel'],
          sources: [
            { url: 'https://svc.test/ozel-good.m3u8', provider: 'IPTV Nexus', height: 720 },
            { url: 'https://svc.test/ozel-dead.m3u8', provider: 'IPTV Nexus', height: 1080 },
          ],
        },
      ],
    }],
    rows: {
      'svc:iptv-nexus:trt1': {
        time: t,
        sources: [
          { url: 'https://svc.test/trt1-hd.m3u8', provider: 'IPTV Nexus', height: 1080, failures: 1, check: { latencyMs: 300 } },
          { url: 'https://svc.test/trt1-sd.m3u8', provider: 'IPTV Nexus', height: 480, failures: 0, check: { latencyMs: 120 } },
        ],
      },
      'svc:iptv-nexus:ozelkanal': {
        time: t,
        sources: [
          { url: 'https://svc.test/ozel-good.m3u8', provider: 'IPTV Nexus', height: 720, failures: 0, check: { latencyMs: 120 } },
          { url: 'https://svc.test/ozel-dead.m3u8', provider: 'IPTV Nexus', height: 1080, failures: 3, check: { latencyMs: 6000 } },
        ],
      },
    },
  };
  const env = splitEnv(monitor, sources);

  const search = await call('/catalog/tv/asp-pool.json?search=' + encodeURIComponent('TRT 1'), env);
  assert.equal(search.res.status, 200);
  const trt = search.body.metas.find(m => m.id === 'asp:pool:direct-trt1');
  assert.ok(trt);
  assert.equal(search.body.metas.some(m => m.id === 'asp:pool:svc-trt1'), false, 'service channel merges into direct channel');
  assert.equal(search.body.metas.some(m => m.name === 'TRT 1'), true);

  const ozel = await call('/catalog/tv/asp-pool.json?search=' + encodeURIComponent('Özel'), env);
  assert.deepEqual(ozel.body.metas.map(m => ({ id: m.id, name: m.name, poster: m.poster })), [{
    id: 'asp:pool:svc-ozelkanal', name: 'Özel Kanal', poster: 'https://logo.test/ozel.png',
  }]);

  const meta = await call('/meta/tv/' + encodeURIComponent('asp:pool:direct-trt1') + '.json', env);
  assert.equal(meta.res.status, 200);
  assert.ok(meta.body.meta.genres.includes('Haber'));
  assert.ok(meta.body.meta.genres.includes('Belgesel') === false);

  const stream = await call('/stream/tv/' + encodeURIComponent('asp:pool:svc-ozelkanal') + '.json', env);
  assert.equal(stream.res.status, 200);
  assert.equal(stream.res.headers.get('x-source-status'), 'none');
  assert.deepEqual(stream.body.streams.map(s => s.url), ['https://svc.test/ozel-good.m3u8']);
  assert.equal(stream.body.streams[0].name, 'Servis • IPTV Nexus • 720p');
  assert.equal(stream.body.streams[0].title, 'Özel Kanal');
  assert.deepEqual(stream.body.streams[0].behaviorHints, { isLive: true });

  const merged = await call('/stream/tv/' + encodeURIComponent('asp:pool:direct-trt1') + '.json', env);
  assert.equal(merged.res.status, 200);
  const svcStream = merged.body.streams.find(s => s.url === 'https://svc.test/trt1-sd.m3u8');
  assert.equal(svcStream.name, 'Servis • IPTV Nexus • 480p');
  assert.ok(merged.body.streams.some(s => s.url === 'https://svc.test/trt1-hd.m3u8'));

  const status = await call('/pool-status.json?details=1', env);
  assert.equal(status.res.status, 200);
  assert.equal(status.body.lanes.service.channels, 2);
  assert.equal(status.body.lanes.service.sources, 4);
  assert.equal(status.body.services.providers[0].id, 'iptv-nexus');
  assert.equal(status.body.services.providers[0].ok, true);
  assert.ok(status.body.channelsList.some(c => c.key === 'svc-ozelkanal'));
  const directTrt = status.body.channelsList.find(c => c.key === 'direct-trt1');
  assert.equal(directTrt.lanes.service, 2);
  assert.ok(!/https?:|m3u8|"url"|svc\.test/i.test(JSON.stringify(status.body)));

  const health = await call('/health', env);
  assert.equal(health.body.status, 'ok');
  assert.equal(health.body.pool.channels, status.body.channels);
  assert.ok(health.body.pool.providers >= 2);
  assert.equal(health.body.services.configured, 16);
  assert.equal(health.body.services.cached, 1);
  assert.equal(health.body.services.ok, 1);
  assert.equal(health.body.services.failed, 0);
  assert.equal(health.body.checked, 1);
  assert.equal(health.body.healthy, 1);
});
