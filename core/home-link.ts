// The web Studio's Home uses the same query-based addresses as project links. Only public
// Hub names and a fixed set of views travel in them, never a folder or a search field.
export const marketFilters = ['all', 'project', 'bundle', 'layer', 'skill', 'lut', 'token', 'rule', 'image', 'video', 'music', 'sfx'] as const;
export type MarketRoute = {
  filter: (typeof marketFilters)[number];
  pack?: string;
  item?: { kind: string; name: string };
};
const views = ['home', 'recent', 'elsewhere', 'cloud', 'renders'] as const;
export type HomeRoute = (typeof views)[number] | MarketRoute;
const keys = ['view', 'market', 'pack', 'itemKind', 'itemName'];

export function readHome(href: string): HomeRoute | undefined {
  const u = new URL(href);
  const q = u.searchParams;
  if (u.pathname !== '/' || ['project', 'local', 'open', 'code', 'state', 'error'].some((k) => q.has(k))) return;
  if (!q.has('market')) return views.find((v) => v === q.get('view')) ?? 'home';
  const filter = marketFilters.find((f) => f === q.get('market')) ?? 'all';
  const pack = q.get('pack');
  if (!pack || !/^(?:@[\w.-]+\/)?[\w-][\w.-]*$/.test(pack)) return { filter };
  const kind = q.get('itemKind');
  const name = q.get('itemName');
  return kind && name && /^[a-z]+$/.test(kind) && !/[\p{Cc}\ufffd]/u.test(name) ? { filter, pack, item: { kind, name } } : { filter, pack };
}

export function homeHref(href: string, route: HomeRoute): string {
  const u = new URL(href);
  const q = u.searchParams;
  for (const k of keys) q.delete(k);
  if (typeof route === 'string') {
    if (views.includes(route) && route !== 'home') q.set('view', route);
  } else {
    q.set('market', route.filter);
    if (route.pack) {
      q.set('pack', route.pack);
      if (route.item) {
        q.set('itemKind', route.item.kind);
        q.set('itemName', route.item.name);
      }
    }
  }
  return u.href;
}

export function parentMarket({ filter, pack, item }: MarketRoute): MarketRoute {
  return item && pack ? { filter, pack } : { filter };
}

type Page = { location: { href: string }; history: Pick<History, 'state' | 'back' | 'replaceState' | 'pushState'> };

export function routedItem<T extends { kind: string; name: string }>(route: MarketRoute, card: { name: string; items?: T[] }) {
  const target = route.item;
  if (!target || card.name !== route.pack) return;
  return card.items?.find((i) => i.kind === target.kind && i.name === target.name);
}

/** Each navigation, including leaving the Marketplace, retires both outcomes of the previous lookup. */
export function marketRequests() {
  let generation = 0;
  return () => {
    const request = ++generation;
    return () => request === generation;
  };
}

export function visitHome(page: Page, route: HomeRoute, replace = false) {
  const { history, location } = page;
  const current = readHome(location.href);
  if (!current) return;
  const href = homeHref(location.href, route);
  if (href === location.href) return;
  const detail = typeof route !== 'string' && !!route.pack && typeof current !== 'string';
  const state = { ...history.state, mogaDetail: detail && !replace };
  if (replace) history.replaceState(state, '', href);
  else history.pushState(state, '', href);
}

export function backMarket(page: Page) {
  const current = readHome(page.location.href);
  if (!current || typeof current === 'string' || !current.pack) return;
  if (page.history.state?.mogaDetail) page.history.back();
  else visitHome(page, parentMarket(current), true);
}
