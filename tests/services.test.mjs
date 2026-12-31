import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  SERVICE_DEFAULT_MAX,
  categoryGenres,
  cleanChannelName,
  extractPlaylistUrls,
  fetchService,
  mergeServiceChannels,
  parseIptvNexusChannels,
  parseM3UChannels,
  parseServicePayloads,
  parseUmutChannels,
  parseUsaTvNextChannels,
} from '../scripts/services.mjs';

const service = name => ({ id: name.toLowerCase(), name, format: 'm3u' });

test('cleanChannelName strips quality and decoration suffixes', () => {
  assert.equal(cleanChannelName('TRT 1 (1080p)'), 'TRT 1');
  assert.equal(cleanChannelName('TRT 2 Ⓖ'), 'TRT 2');
  assert.equal(cleanChannelName('[Not 24/7] Kanal D (720p) [Geo-blocked]'), '[Not 24/7] Kanal D');
  assert.equal(cleanChannelName('  A Haber   HD  '), 'A Haber');
  assert.equal(cleanChannelName('beIN SPORTS 1 FHD'), 'beIN SPORTS 1');
  assert.equal(cleanChannelName('Kanali 7 Ⓢ'), 'Kanali 7');
  assert.equal(cleanChannelName('CNA Ⓣ'), 'CNA');
  assert.equal(cleanChannelName(''), '');
});

test('categoryGenres maps provider categories to pool genres', () => {
  assert.deepEqual(categoryGenres(['news']), ['haber']);
  assert.deepEqual(categoryGenres(['sports', 'news']), ['spor', 'haber']);
  assert.deepEqual(categoryGenres(['Sinema & Dizi']), ['sinema']);
  assert.deepEqual(categoryGenres(['Kültür & Dini']), ['kultur']);
  assert.deepEqual(categoryGenres(['general', 'unknown']), []);
  assert.deepEqual(categoryGenres(['🇹🇷 SPOR KANALLARI']), ['spor']);
  assert.deepEqual(categoryGenres(['🇹🇷 HABER KANALLARI']), ['haber']);
  assert.deepEqual(categoryGenres(['🇹🇷 BELGESEL & ÇOCUK']), ['cocuk', 'belgesel']);
  assert.deepEqual(categoryGenres(['🇹🇷 ULUSAL KANALLAR']), []);
  assert.deepEqual(categoryGenres(['Haber | Standart (Yedek)']), ['haber']);
  assert.deepEqual(categoryGenres(['Spor | beIN Sports']), ['spor']);
  assert.deepEqual(categoryGenres(['Sinema | Cineverse']), ['sinema']);
  assert.deepEqual(categoryGenres(['Dizi']), ['sinema']);
  assert.deepEqual(categoryGenres(['Radyo']), ['muzik']);
  assert.deepEqual(categoryGenres(['Dini']), ['kultur']);
  assert.deepEqual(categoryGenres(['Eğitim']), ['kultur']);
  assert.deepEqual(categoryGenres(['Avrupa & KKTC']), ['uluslararasi']);
  assert.deepEqual(categoryGenres(['4K TR']), []);
  assert.deepEqual(categoryGenres(['Ulusal | RAW']), []);
  assert.deepEqual(categoryGenres(['Classic;Comedy;Public;Series']), ['sinema']);
  assert.deepEqual(categoryGenres(['Documentaries (EN)']), ['belgesel']);
  assert.deepEqual(categoryGenres(['Animation;Kids']), ['cocuk']);
  assert.deepEqual(categoryGenres(['Science & Nature']), ['belgesel']);
  assert.deepEqual(categoryGenres(['Faith & Family']), ['kultur']);
  assert.deepEqual(categoryGenres(['Sports & Outdoors']), ['spor']);
  assert.deepEqual(categoryGenres(['Auto & Motorsports']), ['spor']);
  assert.deepEqual(categoryGenres(['TV & Entertainment']), []);
});

test('M3U parser keeps public HTTPS streams and infers quality from raw names', () => {
  const text = `\uFEFF#EXTM3U
#EXTINF:-1 tvg-name="TRT 1" tvg-logo="https://logo.test/trt1.png" group-title="Haber",TRT 1 (1080p)
https://cdn.test/trt1/index.m3u8
#EXTINF:-1 tvg-logo="http://logo.test/bad.png" group-title="Spor",Kanal B 720p
https://cdn.test/b/index.m3u8
#EXTINF:-1 group-title="Çocuk",Disney Channel
http://cdn.test/insecure.m3u8
#EXTINF:-1,Private Host
https://127.0.0.1/live.m3u8
#EXTINF:-1,Local Host
https://localhost/live.m3u8
#EXTINF:-1,Credential URL
https://user:pass@cdn.test/cred.m3u8
#EXTINF:-1,Nonstandard Port
https://cdn.test:8443/port.m3u8
#EXTINF:-1,Internal Name
https://stream.internal/live.m3u8
`;
  const rows = parseM3UChannels(text, service('IPTV-org'));
  assert.equal(rows.length, 2);
  assert.deepEqual(rows[0], {
    key: 'trt1',
    name: 'TRT 1',
    poster: 'https://logo.test/trt1.png',
    genres: ['haber'],
    sources: [{ url: 'https://cdn.test/trt1/index.m3u8', height: 1080, provider: 'IPTV-org' }],
  });
  assert.equal(rows[1].name, 'Kanal B');
  assert.equal(rows[1].poster, null);
  assert.equal(rows[1].sources[0].height, 720);
  assert.deepEqual(rows[1].genres, ['spor']);
  const merged = parseServicePayloads(service('IPTV-org'), [text]);
  assert.equal(merged.channels.length, 2);
  assert.deepEqual(merged.channels.map(c => c.name), ['Kanal B', 'TRT 1']);
});

test('M3U parser adds tvg-backup sources, dedupes them and skips insecure backups', () => {
  const text = `#EXTM3U
#EXTINF:-1 tvg-id="TRT1.tr" tvg-name="TRT 1" tvg-logo="https://logo.test/trt1.png" tvg-backup="https://backup.test/trt1.m3u8" group-title="🇹🇷 ULUSAL KANALLAR",TRT 1 HD
https://cdn.test/trt1.m3u8
#EXTINF:-1 tvg-backup="https://cdn.test/same.m3u8" group-title="Haber",A Haber HD
https://cdn.test/same.m3u8
#EXTINF:-1 tvg-backup="http://backup.test/insecure.m3u8" group-title="Haber",Haber TV
https://cdn.test/haber.m3u8
#EXTINF:-1 tvg-backup="https://backup.test/only.m3u8" group-title="Haber",Yedek TV
http://cdn.test/insecure-primary.m3u8
`;
  const rows = parseM3UChannels(text, service('Anthology'));
  assert.equal(rows.length, 4);
  assert.deepEqual(rows[0].sources, [
    { url: 'https://cdn.test/trt1.m3u8', height: 0, provider: 'Anthology' },
    { url: 'https://backup.test/trt1.m3u8', height: 0, provider: 'Anthology' },
  ]);
  assert.equal(rows[1].sources.length, 1);
  assert.equal(rows[2].sources.length, 1);
  assert.deepEqual(rows[3].sources, [{ url: 'https://backup.test/only.m3u8', height: 0, provider: 'Anthology' }]);
  const cfg = { id: 'anthology', name: 'Anthology', format: 'm3u', maxPerChannel: 3, preserveSourceOrder: true };
  const parsed = parseServicePayloads(cfg, [text]);
  assert.deepEqual(parsed.channels.find(c => c.name === 'TRT 1').sources.map(s => s.url), [
    'https://cdn.test/trt1.m3u8',
    'https://backup.test/trt1.m3u8',
  ]);
  const filtered = parseM3UChannels(`#EXTM3U
#EXTINF:-1,Embed Only
https://www.youtube.com/watch?v=abc
#EXTINF:-1 tvg-backup="https://cdn.test/backup.m3u8",Blocked Host
https://kool.ws/live/play/123
#EXTINF:-1,Direct
https://cdn.test/direct.m3u8
`, { ...service('Anthology'), excludeHosts: ['kool.ws', 'youtube.com'] });
  assert.equal(filtered.length, 2);
  assert.equal(filtered.find(c => c.name === 'Embed Only'), undefined);
  assert.deepEqual(filtered.find(c => c.name === 'Blocked Host').sources.map(s => s.url), ['https://cdn.test/backup.m3u8']);
});

test('M3U parser skips excluded names and can upgrade legacy HTTP stream URLs', () => {
  const rows = parseM3UChannels(`#EXTM3U
#EXTINF:-1,TANITIM
https://cdn.test/promo.mp4
#EXTINF:-1,HTTP Kanal
http://cdn.test/live.m3u8
#EXTINF:-1,Normal Kanal
https://m3u.ch/nested.m3u
#EXTINF:-1,Direct Kanal
https://cdn.test/direct.m3u8
`, { ...service('Antensiz TV'), excludeNames: ['Tanıtım'], excludeHosts: ['m3u.ch'], upgradeHttp: true });
  assert.deepEqual(rows.map(c => c.name), ['HTTP Kanal', 'Direct Kanal']);
  assert.equal(rows[0].sources[0].url, 'https://cdn.test/live.m3u8');
  assert.deepEqual(rows[1].sources.map(s => s.url), ['https://cdn.test/direct.m3u8']);
});

test('VavoTV M3U parser normalizes categorized Vavoo playlist entries', () => {
  const text = `#EXTM3U
#EXTINF:-1 tvg-logo="https://logo.test/atv.png" group-title="Ulusal | RAW",ATV RAW (1)
http://xbyte.lxi.be/vavo.php?ID=1
#EXTINF:-1 group-title="4K TR",4K TR: ATV HD (1)
http://xbyte.lxi.be/vavo.php?ID=2
#EXTINF:-1 group-title="Spor | beIN Sports",BEIN SPORTS 1 HD (TURKEY) (1)
http://xbyte.lxi.be/vavo.php?ID=3
#EXTINF:-1 group-title="Spor | beIN Sports",BEIN SPORTS 1 [LIVE DURING EVENTS ONLY] (7)
http://xbyte.lxi.be/vavo.php?ID=4
#EXTINF:-1 group-title="4K TR",4K TR: TRT 4K (1)
http://xbyte.lxi.be/vavo.php?ID=5
#EXTINF:-1 group-title="Ulusal | 4K & UHD",TRT 4K (6)
http://xbyte.lxi.be/vavo.php?ID=6
#EXTINF:-1 group-title="Sinema | Cinemaximum",CINEMAXIMUM 1 ʜᴅ (1)
http://xbyte.lxi.be/vavo.php?ID=7
#EXTINF:-1 group-title="Haber | RAW",CNN T RK HD (1)
http://xbyte.lxi.be/vavo.php?ID=8
#EXTINF:-1 group-title="4K TR",4K TR: S NEMA TV 1001 HD (1)
http://xbyte.lxi.be/vavo.php?ID=9
`;
  const cfg = {
    id: 'vavotv', name: 'VavoTV Kategorili', format: 'm3u',
    upgradeHttp: true, stripNamePrefixes: ['4K TR:'], maxPerChannel: 3,
  };
  const rows = parseM3UChannels(text, cfg);
  assert.deepEqual(rows.map(r => r.name), [
    'ATV', 'ATV', 'BEIN SPORTS 1', 'BEIN SPORTS 1', 'TRT 4K', 'TRT 4K', 'CINEMAXIMUM 1',
    'CNN Türk', 'Sinema TV 1001',
  ]);
  assert.deepEqual(rows.map(r => r.key), [
    'atv', 'atv', 'beinsports1', 'beinsports1', 'trt4k', 'trt4k', 'cinemaximum1',
    'cnnturk', 'sinematv1001',
  ]);
  assert.deepEqual(rows[0].sources, [{ url: 'https://xbyte.lxi.be/vavo.php?ID=1', height: 0, provider: 'VavoTV Kategorili' }]);
  assert.equal(rows[1].sources[0].height, 0, 'the 4K TR: catalog prefix does not mark every stream 4K');
  assert.equal(rows[4].sources[0].height, 2160);
  assert.deepEqual(rows[2].genres, ['spor']);
  assert.deepEqual(rows[4].genres, []);
  assert.equal(rows[0].poster, 'https://logo.test/atv.png');
  assert.equal(rows[6].name, 'CINEMAXIMUM 1');
  assert.deepEqual(rows[6].genres, ['sinema']);
  assert.deepEqual(rows[7].genres, ['haber']);
  assert.ok(rows.every(r => r.sources.every(s => s.url.startsWith('https://'))));

  const parsed = parseServicePayloads(cfg, [text]);
  assert.deepEqual(parsed.channels.map(c => c.name), ['ATV', 'BEIN SPORTS 1', 'CINEMAXIMUM 1', 'CNN Türk', 'Sinema TV 1001', 'TRT 4K']);
  const atv = parsed.channels.find(c => c.key === 'atv');
  assert.deepEqual(atv.sources.map(s => s.url), [
    'https://xbyte.lxi.be/vavo.php?ID=1',
    'https://xbyte.lxi.be/vavo.php?ID=2',
  ]);
  const bein = parsed.channels.find(c => c.key === 'beinsports1');
  assert.deepEqual(bein.sources.map(s => s.url), [
    'https://xbyte.lxi.be/vavo.php?ID=3',
    'https://xbyte.lxi.be/vavo.php?ID=4',
  ]);
  assert.equal(parsed.channels.find(c => c.key === 'trt4k').sources.length, 2);
});

test('VavoTV runtime service config is registered with safe HTTPS upgrades', () => {
  const config = JSON.parse(fs.readFileSync(new URL('../data/services.json', import.meta.url), 'utf8'));
  const vavo = config.find(s => s.id === 'vavotv');
  assert.ok(vavo);
  assert.equal(vavo.format, 'm3u');
  assert.equal(vavo.upgradeHttp, true);
  assert.deepEqual(vavo.stripNamePrefixes, ['4K TR:']);
  assert.ok(vavo.endpoints.some(url => url.startsWith('https://gist.githubusercontent.com/Realist33/7a2bfb5452cd155bf1b9c8132708c0eb/raw/')));
  assert.equal(new Set(config.map(s => s.id)).size, config.length);
});

test('parseServicePayloads caps oversized catalogs by quality, source count and original order', () => {
  const payload = `#EXTM3U
#EXTINF:-1,Low One
https://cdn.test/low-one.m3u8
#EXTINF:-1,High Two (1080p)
https://cdn.test/high-two.m3u8
#EXTINF:-1,Low Two
https://cdn.test/low-two-a.m3u8
#EXTINF:-1,Low Two
https://cdn.test/low-two-b.m3u8
#EXTINF:-1,Low Three
https://cdn.test/low-three.m3u8
`;
  const cfg = { id: 'capped', name: 'Capped', format: 'm3u', maxChannels: 2 };
  const parsed = parseServicePayloads(cfg, [payload]);
  assert.deepEqual(parsed.channels.map(c => c.name), ['High Two', 'Low Two']);
  assert.equal(parsed.channels.find(c => c.name === 'Low Two').sources.length, 2);
  assert.equal(parseServicePayloads({ ...cfg, maxChannels: 0 }, [payload]).channels.length, 4);
  assert.equal(parseServicePayloads({ ...cfg, maxChannels: undefined }, [payload]).channels.length, 4);
});

test('global feed services are registered with bounded caps and maintained endpoints', () => {
  const config = JSON.parse(fs.readFileSync(new URL('../data/services.json', import.meta.url), 'utf8'));
  const byId = new Map(config.map(s => [s.id, s]));
  const expected = {
    'mjh-nz': ['https://i.mjh.nz/all/kodi-tv.m3u8', 'https://i.mjh.nz/world/kodi-tv.m3u8'],
    'xeriomy-live': ['https://xeriomy.github.io/nuvio-live-tv/nuvio-live.m3u8'],
    'iptv-org-global': ['https://iptv-org.github.io/iptv/index.m3u'],
    'free-tv-global': ['https://raw.githubusercontent.com/Free-TV/IPTV/master/playlist.m3u8'],
    'pluto-tv': ['https://raw.githubusercontent.com/BuddyChewChew/app-m3u-generator/main/playlists/plutotv_all.m3u'],
    'samsung-tv-plus': ['https://raw.githubusercontent.com/BuddyChewChew/app-m3u-generator/main/playlists/samsungtvplus_all.m3u'],
    'roku-channel': ['https://raw.githubusercontent.com/BuddyChewChew/app-m3u-generator/main/playlists/roku_all.m3u'],
    'tubi-tv': ['https://raw.githubusercontent.com/BuddyChewChew/app-m3u-generator/main/playlists/tubi_all.m3u'],
  };
  for (const [id, endpoints] of Object.entries(expected)) {
    const svc = byId.get(id);
    assert.ok(svc, `missing service ${id}`);
    assert.equal(svc.format, 'm3u');
    assert.deepEqual(svc.endpoints, endpoints);
    assert.ok(svc.endpoints.every(url => url.startsWith('https://')));
    assert.ok(svc.maxChannels > 0 && svc.maxChannels <= 250);
    assert.ok(svc.maxPerChannel >= 1 && svc.maxPerChannel <= 3);
    assert.ok(svc.refreshMinutes >= 30);
  }
  assert.ok(byId.get('free-tv-global').excludeHosts.includes('youtube.com'));
  assert.ok(byId.get('free-tv-global').excludeHosts.includes('twitch.tv'));
  assert.ok(byId.get('iptv-org-global').excludeHosts.includes('youtube.com'));
  assert.equal(new Set(config.map(s => s.id)).size, config.length);
});

test('fetchService discovers playlists from a rendered page and falls back to configured endpoints', async () => {
  const page = 'https://site.test/';
  const discovered = 'https://m3u.ch/pl/fresh.m3u';
  const fallback = 'https://site.test/fallback.m3u';
  const html = '<script>const M3U_URL = "https:\\/\\/m3u.ch\\/pl\\/fresh.m3u";</script>';
  const m3u = '#EXTM3U\n#EXTINF:-1,Fresh TV\nhttps://cdn.test/fresh.m3u8\n';
  assert.deepEqual(extractPlaylistUrls(html), [discovered]);
  assert.deepEqual(extractPlaylistUrls('https://site.test/not-a-playlist.mp4 http://insecure.test/x.m3u8'), []);

  const calls = [];
  const svc = {
    id: 'site', name: 'Site Servis', format: 'm3u',
    page, endpoints: [fallback],
  };
  const fetchImpl = async url => {
    calls.push(String(url));
    if (url === page) return new Response(html);
    if (url === discovered || url === fallback) return new Response(m3u);
    return new Response('missing', { status: 404 });
  };
  const result = await fetchService(svc, fetchImpl);
  assert.deepEqual(calls, [page, discovered]);
  assert.equal(result.channels[0].name, 'Fresh TV');
  assert.equal(result.stats.endpoints, 1);

  calls.length = 0;
  const fallbackResult = await fetchService(svc, async url => {
    calls.push(String(url));
    if (url === page) return new Response('<html>no playlist here</html>');
    if (url === fallback) return new Response(m3u);
    return new Response('missing', { status: 404 });
  });
  assert.deepEqual(calls, [page, fallback]);
  assert.equal(fallbackResult.channels[0].name, 'Fresh TV');
});

test('IPTV Nexus parser prefers online streams, honors gallery height and drops blocked/empty channels', () => {
  const payload = JSON.stringify([
    {
      name: 'Haber Kanal (720p)',
      logo: 'https://logo.test/h.png',
      categories: ['news', 'general'],
      streams: [
        { url: 'https://cdn.test/off.m3u8', quality: '1080p', health: { status: 'offline' } },
        { url: 'https://cdn.test/blocked.m3u8', quality: '1080p', health: { status: 'blocked' } },
        { url: 'https://cdn.test/on.m3u8', quality: '720p', health: { status: 'online', media: { height: 720 } } },
        { url: 'http://cdn.test/insecure.m3u8', quality: '1080p', health: { status: 'online' } },
      ],
    },
    { name: 'Boş Kanal', categories: ['sports'], streams: [{ url: 'http://bad.test/x.m3u8' }] },
    { name: 'Spor Kanal', categories: ['sports'], streams: [{ url: 'https://cdn.test/spor.m3u8', quality: '1080p', health: { status: 'online' } }] },
  ]);
  const rows = parseIptvNexusChannels(payload, service('IPTV Nexus'));
  assert.equal(rows.length, 3);
  assert.equal(rows[0].name, 'Haber Kanal');
  assert.deepEqual(rows[0].sources.map(s => s.url), ['https://cdn.test/on.m3u8', 'https://cdn.test/off.m3u8']);
  assert.equal(rows[0].sources[0].height, 720);
  assert.equal(rows[0].sources[1].height, 1080);
  assert.deepEqual(rows[0].genres, ['haber']);
  assert.deepEqual(rows[2].genres, ['spor']);
  const cfg = { ...service('IPTV Nexus'), format: 'iptv-nexus', maxPerChannel: 3, preserveSourceOrder: true };
  const parsed = parseServicePayloads(cfg, [payload]);
  assert.equal(parsed.channels.length, 2);
  assert.deepEqual(parsed.channels.find(c => c.name === 'Haber Kanal').sources.map(s => s.url), ['https://cdn.test/on.m3u8', 'https://cdn.test/off.m3u8']);
  assert.throws(() => parseIptvNexusChannels('{}', cfg), /parse-failed/);
});

test('Umut JSON parser reads channels object, metadata and deduplicates URLs', () => {
  const payload = JSON.stringify({
    updated_at: '2026-12-29 15:12:25 (TSİ)',
    channels: [
      { name: 'CNN Türk', category: 'Haber', logo: 'https://logo.test/cnn.png', url: 'https://cdn.test/cnn.m3u8' },
      { name: 'CNN TÜRK HD', category: 'Haber', url: 'https://cdn.test/cnn.m3u8' },
      { name: 'Çocuk TV', category: 'Çocuk', url: 'https://cdn.test/cocuk.m3u8' },
      { name: 'Bad', category: 'Haber', url: 'ftp://cdn.test/x' },
      { name: 'Private', category: 'Haber', url: 'https://10.0.0.2/x.m3u8' },
    ],
  });
  const cfg = { id: 'umut', name: 'Umut IPTV', format: 'umut-iptv' };
  const rows = parseUmutChannels(payload, cfg);
  assert.equal(rows.length, 3);
  assert.equal(rows[0].name, 'CNN Türk');
  assert.equal(rows[1].name, 'CNN TÜRK');
  const parsed = parseServicePayloads(cfg, [payload]);
  assert.equal(parsed.updatedAt, '2026-12-29 15:12:25 (TSİ)');
  assert.equal(parsed.channels.find(c => c.name === 'CNN Türk').sources.length, 1);
  assert.deepEqual(parsed.channels.find(c => c.name === 'Çocuk TV').genres, ['cocuk']);
  assert.deepEqual(parseUmutChannels('[]', cfg), []);
  assert.throws(() => parseUmutChannels('{}', cfg), /parse-failed/);
});

test('USA TV Next parser preserves source order, caps sources and reads stream metadata', () => {
  const payload = JSON.stringify({
    metas: [
      {
        name: 'ABC',
        poster: 'https://logo.test/abc.png',
        genres: ['News'],
        streams: [
          { url: 'https://cdn.test/1.m3u8', name: 'SD', description: 'Web · HV:ONE' },
          { url: 'https://cdn.test/2.m3u8', name: 'HD', description: 'HV:TWO', behaviorHints: { notWebReady: true } },
          { url: 'https://cdn.test/3.m3u8', name: 'SD', description: 'Web · HV:THREE' },
          { url: 'https://cdn.test/4.m3u8', name: 'HD' },
        ],
      },
      { name: 'Empty', streams: [] },
      { name: 'Bad', streams: [{ url: 'http://cdn.test/x.m3u8' }] },
    ],
  });
  const cfg = { id: 'usa', name: 'USA TV Next', format: 'usa-tv-next', maxPerChannel: 3, preserveSourceOrder: true };
  const rows = parseUsaTvNextChannels(payload, cfg);
  assert.equal(rows.length, 3);
  assert.equal(rows[0].sources.length, 4);
  assert.deepEqual(rows[0].sources.map(s => s.height), [480, 720, 480, 720]);
  assert.deepEqual(rows[0].sources[1].stream, { name: 'HD', description: 'HV:TWO', behaviorHints: { notWebReady: true } });
  const parsed = parseServicePayloads(cfg, [payload]);
  assert.equal(parsed.channels.length, 1);
  assert.deepEqual(parsed.channels[0].sources.map(s => s.url), ['https://cdn.test/1.m3u8', 'https://cdn.test/2.m3u8', 'https://cdn.test/3.m3u8']);
  assert.deepEqual(parsed.channels[0].sources.map(s => s.height), [480, 720, 480]);
  assert.throws(() => parseUsaTvNextChannels('{}', cfg), /parse-failed/);
});

test('mergeServiceChannels enforces caps, dedupes and keeps poster/genre metadata', () => {
  const rows = [
    { key: 'a', name: 'A', poster: null, genres: [], sources: [{ url: 'https://cdn.test/1.m3u8', provider: 'P1', height: 480 }] },
    { key: 'a', name: 'A', poster: 'https://logo.test/a.png', genres: ['haber'], sources: [
      { url: 'https://cdn.test/1.m3u8', provider: 'P1', height: 480 },
      { url: 'https://cdn.test/2.m3u8', provider: 'P2', height: 1080 },
      { url: 'https://cdn.test/3.m3u8', provider: 'P3', height: 720 },
      { url: 'https://cdn.test/4.m3u8', provider: 'P4', height: 360 },
    ] },
  ];
  const merged = mergeServiceChannels(rows, 2);
  assert.equal(merged.length, 1);
  assert.equal(merged[0].poster, 'https://logo.test/a.png');
  assert.deepEqual(merged[0].genres, ['haber']);
  assert.deepEqual(merged[0].sources.map(s => s.url), ['https://cdn.test/2.m3u8', 'https://cdn.test/3.m3u8']);
  assert.equal(mergeServiceChannels([{ key: 'x', name: 'X', sources: [{ url: 'http://bad' }] }]).length, 0);
  assert.equal(SERVICE_DEFAULT_MAX, 3);
});

test('fetchService fetches endpoints, reports per-endpoint warnings and enforces size/parse limits', async () => {
  const m3u = '#EXTM3U\n#EXTINF:-1,Good (720p)\nhttps://cdn.test/good.m3u8\n';
  const calls = [];
  const fetchImpl = async url => {
    calls.push(url);
    if (url.includes('bad')) return new Response('nope', { status: 503 });
    return new Response(m3u, { status: 200, headers: { 'content-length': String(m3u.length) } });
  };
  const svc = {
    id: 'demo', name: 'Demo Servis', homepage: 'https://demo.test', format: 'm3u',
    endpoints: ['https://demo.test/bad.m3u', 'https://demo.test/good.m3u'],
  };
  const result = await fetchService(svc, fetchImpl);
  assert.equal(calls.length, 2);
  assert.equal(result.id, 'demo');
  assert.equal(result.homepage, 'https://demo.test');
  assert.deepEqual(result.stats, { channels: 1, sources: 1, endpoints: 2, errors: ['http-503'] });
  assert.equal(result.channels[0].name, 'Good');
  assert.ok(result.fetchedAt > 0);
  const capped = await fetchService({ ...svc, maxChannels: 1, endpoints: ['https://demo.test/good.m3u'] },
    async () => new Response(m3u + '#EXTINF:-1,Second (1080p)\nhttps://cdn.test/second.m3u8\n'));
  assert.equal(capped.channels.length, 1);
  assert.equal(capped.channels[0].name, 'Second');
  assert.equal(capped.stats.channels, 1);

  await assert.rejects(fetchService(svc, async () => new Response('x', { status: 503 })), /http-503/);
  await assert.rejects(fetchService({ ...svc, endpoints: ['https://demo.test/good.m3u'], maxBytes: 10 }, async () => new Response(m3u)), /too-large/);
  await assert.rejects(fetchService({ ...svc, format: 'iptv-nexus', endpoints: ['https://demo.test/bad.m3u'] }, async () => new Response('{"bad":true}')), /parse-failed/);
  await assert.rejects(fetchService({ ...svc, endpoints: ['https://demo.test/bad.m3u'] }, async () => new Response('#EXTM3U\n#EXTINF:-1,Empty\nhttp://bad.test/x.m3u8\n')), /empty/);
  await assert.rejects(fetchService({ ...svc, endpoints: ['http://demo.test/insecure.m3u'] }, fetchImpl), /invalid-endpoint/);
  await assert.rejects(fetchService({ id: 'x', name: 'X', format: 'unknown', endpoints: ['https://demo.test/x'] }, fetchImpl), /invalid-endpoint/);
});
