# ARMAGEDDON LIVE

BEYOND LIMITS — ASP BOT / Nuvio integration prototype.

This independent project targets a Stremio-compatible addon for Nuvio. Only explicitly authorized streams may be exported. Provider discovery is separate from approval. No live stream testing or deployment is enabled.

## Planned architecture
- `data/providers.json`: provider research registry
- `data/channels.json`: approved channel registry
- `scripts/build.mjs`: static addon generator
- `docs/`: generated static addon files for optional GitHub Pages hosting
- `scripts/pool.mjs`: advanced broadcast pool index, scoring and ranking
- `worker.mjs`: Cloudflare Worker addon (direct feeds, D-Smart, TvVoo and pool)

Nuvio compatibility and hosting must be verified before release.

## Advanced broadcast pool

`scripts/pool.mjs` merges every channel source into one canonical catalog and ranks the available streams per channel at request time.

### Lanes

Each pool entry tracks up to four source lanes:

| Lane | Source | Base score |
| --- | --- | --- |
| `direct` | Curated CDN sources in `data/direct-tr.json` | 5 |
| `discover` | Streams discovered from a channel's publisher page and host rules | 4 |
| `publisher` | Official publisher-page stream for supported channels | 4 |
| `tvvoo` | TvVoo/Vavoo backup resolved through the existing TvVoo origin | 2 |

Direct channels, D-Smart listings and sports groups are merged when they match by direct feed, TvVoo backup or normalized channel name. The direct source name and poster win; missing posters are filled from listings or groups.

Canonical keys:

- direct channel: `direct-<slug>` (same key as the legacy live shelf)
- listing-only channel: `ds-<slug>`
- group-only channel: `g-<normalized-name>`

Pool IDs are `asp:pool:<key>` on the main addon and `vavoo_pool_<key>` on the TvVoo addon.

### Scoring and rotation

Each candidate gets a 0–100 score built from five parts:

- **Health (0–45):** fresh passing check `45`, one failure `20`, two failures `8`, three or more `0`; unchecked or stale (over 6 hours) `34`.
- **Quality (0–25):** `1080p+` `25`, `720p` `21`, `576p` `17`, `480p` `13`, `360p` `8`, `240p` `4`; unknown `12`. Height is read from the source metadata, label or URL when available.
- **Provider reliability (0–15):** `round(15 × Laplace rate)` where `rate = (healthy + 0.5 × degraded + 1) / (checked + 2)` across fresh monitor rows; unknown providers default to `0.5`.
- **Latency (0–10):** measured only for healthy checks: `≤150ms` `10`, `≤300ms` `9`, `≤600ms` `7`, `≤1200ms` `4`, `≤2500ms` `2`, slower `0`; healthy without a latency sample `8`; everything else `4`.
- **Lane preference (0–5):** direct `5`, discover/publisher `4`, TvVoo `2`.

Ranking rules:

- Duplicate URLs are collapsed, keeping the highest-scoring copy.
- Sources with three or more consecutive failures are circuit-broken and omitted while a non-dead source exists; they are returned only when every source is dead.
- Candidates with the same score rotate in 10-minute buckets using a hash of the channel key, spreading load across equal mirrors without randomizing per request.
- Ties are broken deterministically by lane, height and URL before rotation.

### Worker endpoints

The pool is exposed by `worker.mjs`; all legacy routes and IDs keep working.

- `GET /catalog/tv/asp-pool/genre=&search=&skip=.json` — pool catalog (`genre` accepts genre ids or Turkish names such as `Spor`, `Haber`, `Çocuk`). Extras work both as Stremio path segments (`/catalog/tv/asp-pool/genre=Spor&skip=0.json`) and as query parameters (`/catalog/tv/asp-pool.json?genre=Spor&skip=0`). The TvVoo-prefixed route is `/tvvoo/catalog/tv/asp-pool...`.
- `GET /meta/tv/asp%3Apool%3A<key>.json` — channel metadata, genres and video entry.
- `GET /stream/tv/asp%3Apool%3A<key>.json` — ranked streams from every available lane. Direct/publisher streams are labelled `Direkt • <provider>` with the height appended when the provider label does not already include it; TvVoo streams keep their original names. The `X-Source-Status` header reports TvVoo fetch status (`none` when the channel has no TvVoo backup).
- `GET /pool-status.json` — URL-free pool summary: lane counts, genres, health totals and per-provider reliability/latency. Add `?details` to include per-channel source scores (still URL-free).
- `GET /health` — now includes `pool.channels` and `pool.providers`.

Stream URLs are never included in status endpoints. Monitor checks now record `latencyMs` per source so the latency component has data.

### Tests

`node --test tests/*.test.mjs` covers pool merging, canonical keys, genre classification, filtering, scoring, provider rates, URL dedupe, circuit breaking, 10-minute tie rotation, URL-free status output, real-data merges, mocked TvVoo/publisher resolution and the Worker pool/legacy routes.
