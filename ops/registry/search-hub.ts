// The Marketplace as search answers it (issue #3259): kind hub_package finds packages, kind hub_item the single things
// they hold, and search { ref: "hub_package:<name>" } opens one. Short rows, each with what hub_import takes and the
// page a person can look at: an agent offers what fits a request, and brings in what the person says yes to.
import type { Context } from '../context.ts';
import * as hub from '../hub.ts';
import type { In } from '../operation.ts';

/** How many a search answers when it does not say: the best matches come first. */
const MOST = 12;
/** The items of one package an answer lists before it says how to find the rest. */
const LISTED = 60;
const clip = (s: string, n: number) => (s.length > n ? s.slice(0, n - 1).trimEnd() + '…' : s);
/** A package's page on trymoga.app, where a person sees it before it comes in. */
const pageOf = (name: string) => `https://trymoga.app/market/${name.replace(/^@/, '')}`;
/** What only a 0.x project takes: one component of the old format, which a project made today cannot place. */
const earlier = (kind: string) => kind === 'component';

/** Rows for search kind hub_package or hub_item; filter is hub_search's or hub_items' own input. */
export async function hubRows(ctx: Context, kind: 'hub_package' | 'hub_item', i: In): Promise<Record<string, unknown>[]> {
  const query = String(i.q ?? '').trim();
  const f = { ...i.filter } as In;
  const limit = f.limit ?? (i.limit && i.limit <= 100 ? i.limit : MOST);
  const offset = f.offset ?? 0;
  if (kind === 'hub_package') {
    const { packages } = await hub.searchFor(ctx.project, query, limit, f.sort ?? 'hot', f.kind ?? 'all', offset, f.tag ?? i.tag);
    return packages
      .filter((c) => f.kind || !earlier(c.kind))
      .map((c) => ({
        ref: `hub_package:${c.name}`,
        type: c.kind,
        title: c.title,
        description: clip(c.description, 300),
        ...(c.tags?.length ? { tags: c.tags } : {}),
        ...(c.contents ? { contents: c.contents } : {}),
        license: c.license,
        page: pageOf(c.name),
        ...(c.imported ? { imported: c.imported.version } : {}),
      }));
  }
  const { items } = await hub.itemsFor(ctx.project, { query, sort: f.sort ?? 'hot', kind: f.kind, type: f.type, use: f.use, limit, offset });
  return items
    .filter((x) => f.kind || !earlier(x.kind))
    .map((x) => ({
      ref: `hub_package:${x.package.name}`,
      type: x.kind,
      title: x.title,
      description: clip(x.description, 200),
      ...(x.media?.use ? { use: x.media.use } : {}),
      ...(x.media?.duration ? { duration: x.media.duration } : {}),
      import: takes(x.package.name, x.whole ? undefined : `${x.kind}:${x.name}`),
      license: x.package.license,
      page: pageOf(x.package.name),
      ...(x.imported ? { imported: true } : {}),
    }));
}

/** hub_import's input for a package, or one item of it. */
const takes = (name: string, item?: string) => (item ? { name, items: [item] } : { name });

/** One package, opened: what it is, its skill, and each thing it holds with what brings just that one in. */
export async function openHub(ctx: Context, name: string): Promise<Record<string, unknown>> {
  const r = await hub.infoFor(ctx.project, name);
  const items = r.items ?? [];
  return {
    ref: `hub_package:${r.name}`,
    type: r.kind,
    title: r.title,
    description: r.description,
    version: r.version,
    license: r.license,
    ...(r.publisher ? { publisher: r.publisher.name } : {}),
    page: pageOf(r.name),
    ...(r.imported ? { imported: r.imported.version } : {}),
    // a project opens as a new project when it is imported whole: what it holds comes in by items
    ...(r.kind === 'project' ? { whole: 'hub_import without items opens it as a new project; give items to use them in this one' } : { import: takes(r.name) }),
    items: items.slice(0, LISTED).map((x) => ({
      type: x.kind,
      title: x.title,
      ...(x.description ? { description: clip(x.description, 240) } : {}),
      ...(r.kind === 'source' ? {} : { import: `${x.kind}:${x.name}` }),
      ...(x.imported ? { imported: true } : {}),
    })),
    ...(items.length > LISTED ? { more: `${items.length - LISTED} more: search { kind: "hub_item", q }` } : {}),
  };
}
