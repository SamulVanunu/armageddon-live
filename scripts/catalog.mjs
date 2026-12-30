// Single canonical addon manifest and catalog menu shared by the Worker and
// the static build. Every source lane is exposed through the unified pool.
import { GENRES } from './pool.mjs';

export const ADDON_ID = 'io.armageddon.live';
export const ADDON_VERSION = '1.0.0';
export const POOL_CATALOG_ID = 'asp-pool';
export const POOL_CATALOG_NAME = 'ARMAGEDDON LIVE';

// Legacy catalog IDs stay as aliases to the pool for already-installed clients.
export const LEGACY_POOL_CATALOG_IDS = [
  'asp-live',
  'asp-direct',
  'dsmart-go',
  'live-sports',
  'live-bein',
  'live-direct',
];

export function buildManifest() {
  return {
    id: ADDON_ID,
    version: ADDON_VERSION,
    name: 'ARMAGEDDON LIVE',
    description: 'Türkiye • Tüm kaynaklar tek yayın havuzunda',
    resources: ['catalog', 'meta', 'stream'],
    types: ['tv'],
    idPrefixes: ['asp:', 'vavoo_'],
    catalogs: [{
      type: 'tv',
      id: POOL_CATALOG_ID,
      name: POOL_CATALOG_NAME,
      extra: [
        { name: 'search' },
        { name: 'skip' },
        { name: 'genre', options: GENRES.map(g => g.name) },
      ],
    }],
  };
}
