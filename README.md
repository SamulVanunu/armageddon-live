# ARMAGEDDON LIVE

BEYOND LIMITS — ASP BOT / Nuvio integration prototype.

This independent project targets a Stremio-compatible addon for Nuvio. Provider discovery is separate from approval. Runtime service catalogs are fetched, refreshed and health-checked by the Worker's Durable Objects; stream URLs are never exposed in public status endpoints.

## Architecture
Everything is exposed through one manifest and one unified pool catalog (`asp-pool`). Direct feeds, D-Smart listings, sports groups, publisher pages, runtime services and TvVoo backups are merged into canonical channels instead of being published as separate addons or catalogs.

- `data/providers.json`: research registry
- `data/services.json`: runtime service endpoints, formats and refresh intervals
- `data/channels.json`: approved channel registry
- `scripts/catalog.mjs`: shared manifest/catalog definition used by the Worker and static build
- `scripts/build.mjs`: static addon generator
- `docs/`: generated static addon files for optional GitHub Pages hosting
- `scripts/pool.mjs`: advanced broadcast pool index, scoring, canonical names and ranking
- `scripts/services.mjs`: service catalog parsers, normalizers and fetchers
- `worker.mjs`: Cloudflare Worker addon (unified pool plus legacy-compatible direct, D-Smart and TvVoo handlers)

Nuvio compatibility and hosting must be verified before release.

## Advanced broadcast pool

`scripts/pool.mjs` merges every channel source into one canonical catalog and ranks the available streams per channel at request time.

### Lanes

Each pool entry tracks five source lanes:

| Lane | Source | Base score |
| --- | --- | --- |
| `direct` | Curated CDN sources in `data/direct-tr.json` | 5 |
| `discover` | Streams discovered from a channel's publisher page and host rules | 4 |
| `publisher` | Official publisher-page stream for supported channels | 4 |
| `service` | Runtime-fetched third-party service catalogs (`data/services.json`) | 3 |
| `tvvoo` | TvVoo/Vavoo backup resolved through the existing TvVoo origin | 2 |

Direct channels, D-Smart listings, sports groups and runtime service channels are merged when they match by direct feed, TvVoo backup or normalized channel name (quality/decoration/country suffixes stripped, `TV` spacing normalized and known provider aliases such as `TRT Spor 2 → TRT Spor Yıldız`, `TRT 2 Kültür & Sanat → TRT 2`, `TRT 3 / TBMM TV → TBMM TV`, `NTV Haber → NTV`, `Discovery ID → Investigation Discovery`, `Al Zahra TV Turkish → Al-Zahra TV Turkic`, `Ekol Sports → Ekol Sport` and `A2TV → A2` collapsed). The direct source name and poster win; missing posters and genre hints are filled from services and listings. Service sources are deduplicated against direct URLs.

Canonical keys:

- direct channel: `direct-<slug>` (same key as the legacy live shelf)
- listing-only channel: `ds-<slug>`
- group-only channel: `g-<normalized-name>`
- service-only channel: `svc-<normalized-name>`

Pool IDs are `asp:pool:<key>` on the main addon and `vavoo_pool_<key>` on the legacy TvVoo prefix. Both the main `/manifest.json` and legacy `/tvvoo/manifest.json` now advertise only the single `asp-pool` catalog.

### Runtime services and automatic refresh

`data/services.json` configures the runtime service catalog lane:

| Service | Format | Refresh | Max sources/channel |
| --- | --- | --- | --- |
| IPTV-org | M3U (country + language lists) | 30 min | 3 |
| Free-TV | M3U | 60 min | 2 |
| IPTV Nexus | JSON API with upstream health/quality | 30 min | 3 |
| Umut IPTV | JSON | 60 min | 2 |
| USA TV Next | Stremio catalog JSON | 180 min | 3 |
| Anthology | M3U with `tvg-backup` resilience hints (non-stream embed hosts excluded) | 45 min | 3 |
| Antensiz TV | Site page discovers its M3U playlist each refresh; committed snapshot fallback refreshed by GitHub Actions | 45 min | 3 |
| VavoTV Kategorili | Categorized Vavoo M3U gist with logos; `http://` play URLs upgraded to HTTPS, `4K TR:` prefix stripped and broken Turkish labels repaired for display | 60 min | 3 |
| i.mjh.nz | M3U TV-only `all/kodi-tv.m3u8` + `world/kodi-tv.m3u8` | 60 min | 2 (max 250 channels) |
| Nuvio Live TV | M3U channel list from `xeriomy/nuvio-live-tv` | 60 min | 2 (max 50 channels) |
| IPTV-org Global | M3U global `index.m3u` | 120 min | 2 (max 250 channels) |
| Free-TV Global | M3U global `playlist.m3u8` | 120 min | 2 (max 150 channels) |
| Pluto TV | M3U from `BuddyChewChew/app-m3u-generator` | 120 min | 2 (max 120 channels) |
| Samsung TV Plus | M3U from `BuddyChewChew/app-m3u-generator` | 120 min | 2 (max 120 channels) |
| The Roku Channel | M3U from `BuddyChewChew/app-m3u-generator` | 120 min | 2 (max 80 channels) |
| Tubi | M3U from `BuddyChewChew/app-m3u-generator` | 120 min | 2 (max 80 channels) |

All service adapters keep only public HTTPS URLs (credentials, nonstandard ports, private/local hosts and insecure HTTP are rejected; a service can opt into upgrading legacy `http://` stream URLs to HTTPS with `upgradeHttp`), strip quality decorations from channel names, map provider categories to pool genres and cap sources per channel. Oversized global catalogs are bounded with `maxChannels`: channels are ranked by best quality, source count, genre coverage and original order, which keeps the catalog and health-check workload within Worker budgets. IPTV Nexus honors upstream online ranking, drops blocked streams and preserves its source order; USA TV Next, Anthology and Antensiz TV preserve catalog order. Anthology adds `tvg-backup` entries as additional sources; embed-only hosts (YouTube, kool.ws) and dead mirror hosts are skipped via `excludeHosts` (matching the host and its subdomains). The global IPTV-org and Free-TV feeds also exclude social/embed hosts. Antensiz TV re-reads the playlist URL from `https://antensiztv.com.tr/` on every refresh, falls back to the committed `data/antensiztv.m3u` snapshot (refreshed every 30 minutes by `.github/workflows/update-antensiztv.yml`, because the direct playlist host rate-limits Cloudflare Worker egress with HTTP 429), and uses `excludeNames`/`excludeHosts` to drop the promo reel and nested playlist entries. VavoTV Kategorili reads the categorized/logolu gist (`data/services.json`), upgrades its `http://xbyte.lxi.be/vavo.php?ID=…` links to HTTPS, strips source index suffixes and `4K TR:` prefixes before quality inference, maps its `group-title` categories (including `|` subcategories) to pool genres and repairs common dropped-letter labels such as `CNN T RK → CNN Türk` and `S NEMA TV → Sinema TV`; its provider targets often 302 to plain-HTTP IP hosts, which the Worker health check intentionally classifies as `redirect`/unhealthy while players following redirects can still play them. Service health checks follow public HTTPS cross-host redirects (common on CDN redirectors) while rejecting private/local/non-HTTPS hops.

New resource coverage decisions (checked 2026-12-31):

- **i.mjh.nz:** integrated only the TV-only `all/kodi-tv.m3u8` and `world/kodi-tv.m3u8` feeds. The larger `all/raw.m3u8` is majority radio, `all/tvh-tv.m3u8` uses unsupported `pipe://ffmpeg` URLs, provider-specific playlist paths (PlutoTV, SamsungTVPlus, Plex, Roku, PBS, MeTV, world) return HTTP 404, and the XML/JSON files are EPG/metadata rather than playable playlists.
- **iptv-org:** the new `iptv-org-global` service consumes the indexed HTTPS global playlist; the category, country and language playlists are subsets of that same index, and the existing `iptv-org` service keeps the Turkish country/language split. API JSON endpoints are metadata/EPG (`channels.json`, `logos.json` and `guides.json` exceed the 4 MB fetch cap; `streams.json` duplicates the indexed playlists) and are not added as stream services.
- **BuddyChewChew/app-m3u-generator:** Pluto TV, Samsung TV Plus, Roku Channel and Tubi global playlists are integrated. The Plex playlist is skipped because its stream URLs embed `X-Plex-Token` credentials and Plex endpoints returned HTTP 451 from Turkey; regional playlists are subsets of the integrated `_all` playlists.
- **xeriomy/nuvio-live-tv:** integrated as Nuvio Live TV. **dearbulut/iptv:** remains covered by the existing IPTV Nexus Turkish endpoint.
- **MoveOnJoy:** `fl2.moveonjoy.com` redirects to an administrative portal and `fl3.moveonjoy.com` does not resolve; no usable playlist was found.
- **Discovery sites:** iptvcat, open-iptv, free-codecs, m3u.codes and playlistm3u are HTML guides or dynamic tokenized lists without a stable dedicated HTTPS playlist feed, so they are kept as research leads rather than runtime services.

The `sources-v1` Durable Object stores one normalized snapshot per service plus channel health rows in SQLite. The `*/2 * * * *` cron and the 60-second alarm keep it running:

- A service is refreshed when its `refreshMinutes` interval is due; failures retry after 5 minutes and keep the previous cached snapshot instead of dropping channels.
- Failed or removed services are reflected in `refresh.providers` (`ok`, `error`); removed cache rows and health rows are pruned.
- Health checks verify playable HLS/MPEG-TS media (including encrypted HLS segments declared with `#EXT-X-KEY`), record latency and consecutive failures, and update 8 channels per scan (one check batch per minute, keeping a full pass inside the 6-hour freshness window). Each batch round-robins across services so large catalogs cannot leave newer services unchecked for hours. A refresh pass skips health checks to keep subrequest budgets bounded.
- Service health feeds the same provider rates, circuit breaker and stream ranking as direct lanes. Service candidates are labelled `Servis • <provider> • <height>`.

### Scoring and rotation

Each candidate gets a 0–100 score built from five parts:

- **Health (0–45):** fresh passing check `45`, one failure `20`, two failures `8`, three or more `0`; unchecked or stale (over 6 hours) `34`.
- **Quality (0–25):** `1080p+` `25`, `720p` `21`, `576p` `17`, `480p` `13`, `360p` `8`, `240p` `4`; unknown `12`. Height is read from the source metadata, label or URL when available.
- **Provider reliability (0–15):** `round(15 × Laplace rate)` where `rate = (healthy + 0.5 × degraded + 1) / (checked + 2)` across fresh monitor rows; unknown providers default to `0.5`.
- **Latency (0–10):** measured only for healthy checks: `≤150ms` `10`, `≤300ms` `9`, `≤600ms` `7`, `≤1200ms` `4`, `≤2500ms` `2`, slower `0`; healthy without a latency sample `8`; everything else `4`.
- **Lane preference (0–5):** direct `5`, discover/publisher `4`, service `3`, TvVoo `2`.

Ranking rules:

- Fresh health status is the first ranking tier: healthy sources rank before unchecked sources, then degraded sources, then dead sources. Score (quality, provider reliability, latency and lane) orders candidates within the same tier, so an unchecked 1080p URL cannot displace a verified working stream.
- Duplicate URLs are collapsed, keeping the highest-scoring copy.
- Sources with three or more consecutive failures are circuit-broken and omitted while a non-dead source exists; they are returned only when every source is dead.
- Candidates with the same health tier and score rotate in 10-minute buckets using a hash of the channel key, spreading load across equal mirrors without randomizing per request.
- Ties are broken deterministically by lane, height and URL before rotation.

### Worker endpoints

The pool is exposed by `worker.mjs` as the single source; all legacy routes and IDs keep working.

- `GET /manifest.json` — one `tv` catalog, `asp-pool` (`ARMAGEDDON LIVE`), with search/skip/genre extras. `/tvvoo/manifest.json` returns the same manifest for old addon URLs.
- `GET /catalog/tv/asp-pool/genre=&search=&skip=.json` — pool catalog (`genre` accepts genre ids or Turkish names such as `Spor`, `Haber`, `Çocuk`). Extras work both as Stremio path segments (`/catalog/tv/asp-pool/genre=Spor&skip=0.json`) and as query parameters (`/catalog/tv/asp-pool.json?genre=Spor&skip=0`). The TvVoo-prefixed route is `/tvvoo/catalog/tv/asp-pool...` with `vavoo_pool_` IDs.
- Legacy catalog IDs (`asp-live`, `asp-direct`, `dsmart-go`, `live-sports`, `live-bein`, `live-direct`) are compatibility aliases to the same pool catalog. Legacy meta/stream IDs (`asp:direct-*`, `asp:live:*`, `asp:ds:*`, `asp:vavoo_*`, `vavoo_live_*`, `vavoo_ds_*`) resolve through the same pool entries.
- `GET /meta/tv/asp%3Apool%3A<key>.json` — channel metadata, genres and video entry.
- `GET /stream/tv/asp%3Apool%3A<key>.json` — ranked streams from every available lane. Direct/publisher streams are labelled `Direkt • <provider>` and service streams `Servis • <provider>`, with the height appended when the provider label does not already include it; TvVoo streams keep their original names. The `X-Source-Status` header reports TvVoo fetch status (`none` when the channel has no TvVoo backup).
- `GET /pool-status.json` — URL-free pool summary: lane counts (including `lanes.service`), genres, health totals (`healthy`, `degraded`, `dead`, `unchecked`, `cold`), per-provider reliability/latency and `services` refresh state (provider ok/error, counts, timestamps). Add `?details` to include per-channel source scores (still URL-free).
- `GET /status.json` — combined URL-free health/pool/monitor/TvVoo status snapshot.
- `GET /health` — includes `channels` (pool total), `pool.channels`, `pool.providers` and a URL-free `services` summary (`configured`, `cached`, `ok`, `failed`, `refreshedAt`, `checkedAt`).
- `GET /channel-status.json` and `GET /tvvoo-status.json` — per-direct-channel and regional TvVoo health without stream URLs.
- `GET /tvvoo/catalog/tv/vavoo_tv_<region>.json` — legacy regional TvVoo compatibility route; not advertised in the unified manifest.

Stream URLs are never included in status endpoints. Health totals separate `unchecked` chains (sources configured but not yet probed) from `cold` channels (no direct/service source to probe, e.g. TvVoo-only entries). Monitor and service checks record `latencyMs` per source so the latency component has data.

### Tests

`node --test tests/*.test.mjs` covers pool merging, canonical keys and provider aliases, genre classification, filtering, scoring, provider rates, URL dedupe, circuit breaking, 10-minute tie rotation, unchecked-vs-cold health reporting, URL-free status output, real-data merges, single-manifest/static-build consistency, service lane merging, service parsers/fetchers (including M3U backup attributes, host exclusions, category normalization and catalog caps), SQLite Durable Object refresh/health/redirect/retry/pruning behavior, mocked TvVoo/publisher resolution and the Worker pool/legacy routes.

### Curated public news feeds (2027-01-02)

A static review of Beleş TiVi 4.1 (version code 55) identified public broadcaster HLS candidates. NHK World-Japan, CBS News 24/7, DW English and Euronews English are curated direct entries; CGTN English gains a second direct source. The five HLS manifests returned valid `#EXTM3U` responses at review time without login or signed query parameters. The app's complete Beleş Plus catalog is not ingested; its redistribution rights and protected content were not verified. These are direct publisher/CDN candidates, not a Beleş TiVi API integration. Normal health checks and alias-based deduplication apply; device playback and future availability remain unverified.

### Second Beleş TiVi review (2027-01-02)

The source list contains 205 EXTINF records, of which 204 have an HTTP(S) URL. The next curated batch adds Bloomberg TV+, Bloomberg Originals, LiveNOW from FOX (not the subscription Fox News channel), NBC News NOW, Arirang World, plus an alternate public Teve2 CDN source. Each added URL returned a valid HLS media playlist (following a variant when necessary); no media segments were downloaded and playback on a physical device remains unverified. The existing Bloomberg Europe and Euro D entries are not duplicated. Sky News (503), ABC News Live (403) and Red Bull TV (unavailable HLS variants) were not activated from this list. The remaining unverified, protected or region-limited feeds are not ingested wholesale. Publisher/partner availability does not establish redistribution rights; any authenticated provider requires documented authorization and a supported integration method.
