// Shared layers are definitions in a source package. Only the engine understands their placement.
// The older web previews still receive a stage document from market_preview.
export function marketStageTarget(i: { kind: string; name: string; package: { name: string } }, web: boolean, native: boolean) {
  const layer = i.kind === 'layer';
  const item = `${layer ? 'component' : i.kind}:${i.name}`;
  const page = web && layer ? 'engine-stage' : 'stage';
  return { page, engine: native || page === 'engine-stage', target: { package: i.package.name, item } };
}

// Only the tab's verified, public layer responses can outlive a preview. Keep the
// same number of recent entries as the package preview cache. The URL includes
// the item and theme; a new card hash misses even when the URL is unchanged.
export async function readLayer(card: { hash?: string; visibility?: string; listed?: boolean }, url: string, init: RequestInit): Promise<Response> {
  const hash = card.hash;
  if (!hash || card.visibility !== 'public' || !card.listed || init.headers || !/(?:^|\/)api\/engine-source\?package=/.test(url)) return fetch(url, init);
  let cache: Cache;
  const key = url + '&placement=2&previewHash=' + encodeURIComponent(hash);
  try {
    cache = await caches.open('moga-market-source-v1');
    const hit = await cache.match(key);
    if (hit && hit.headers.get('x-moga-preview-hash') === hash) return hit;
  } catch {
    return fetch(url, init);
  }
  const response = await fetch(url, init);
  if (response.ok && response.headers.get('x-moga-preview-hash') === hash) {
    // Storage may be unavailable or full. Never delay the first frame for it.
    void cache
      .put(key, response.clone())
      .then(async () => {
        const keys = await cache.keys();
        for (const oldest of keys.slice(0, -8)) await cache.delete(oldest);
      })
      .catch(() => {});
  }
  return response;
}
