// What the Hub lists (DP14): a package's card, as search, details and favorites show it, and the rankings that search
// and the items list (items.ts) order packages by.
import { avatarUrl, type Row } from './base.ts';
import { SOURCE_SKILL } from '../ops/package-format.ts';
import { manifestTags } from '../ops/tags.ts';
import { thumbFile } from '../ops/thumb-file.ts';
import { askedFor } from '../ops/search-words.ts';

/** A bundle's items counted by kind (a media package's by type), and the folder it was packed from; a layer package's layers; a project's compositions, components and media
 * counted, with its compositions' names (the cover's first). */
const bundleOf = (r: Row) => {
  if (r.kind === 'project' && r.manifest) {
    const m = JSON.parse(String(r.manifest)) as { compositions?: string[]; files?: Record<string, string> };
    const paths = Object.keys(m.files ?? {});
    const components = new Set(paths.flatMap((p) => /^components\/([^/]+)\//.exec(p)?.slice(1) ?? []));
    const media = paths.filter((p) => p.startsWith('media/') && !p.startsWith('media/luts/')).length;
    const contents: Record<string, number> = { composition: m.compositions?.length ?? 0 };
    if (components.size) contents.component = components.size;
    if (media) contents.media = media;
    return { contents, compositions: m.compositions ?? [] };
  }
  // a layer package (kind source): how many layers it brings, each its own item under kind layer (items.ts)
  // and the skill that teaches an agent to use them
  if (r.kind === 'source' && r.manifest) {
    const m = JSON.parse(String(r.manifest)) as { components?: string[]; files?: Record<string, string> };
    return { contents: { ...(m.components?.length ? { layer: m.components.length } : {}), ...(m.files?.[SOURCE_SKILL] ? { skill: 1 } : {}) } };
  }
  if ((r.kind !== 'bundle' && r.kind !== 'media') || !r.manifest) return {};
  const m = JSON.parse(String(r.manifest)) as { folder?: string; items?: { kind: string; media?: { type?: string } }[] };
  const contents: Record<string, number> = {};
  // a media package's files by type (image, video, audio), the way its chips show them
  for (const i of m.items ?? []) {
    const k = r.kind === 'media' ? (i.media?.type ?? 'media') : i.kind;
    contents[k] = (contents[k] ?? 0) + 1;
  }
  return { contents, folder: m.folder };
};

export const card = (r: Row, base: string) => {
  const previews = JSON.parse(String(r.previews ?? '[]')) as string[];
  return {
    ...bundleOf(r),
    name: r.name,
    tag: r.tag,
    kind: r.kind,
    title: r.title,
    description: r.description,
    license: r.license,
    // what the Marketplace finds it by (tags.ts)
    tags: r.manifest ? manifestTags(String(r.manifest)) : [],
    // what a component shows, as describe said it where it was packed: an agent reads what it is without downloading it
    ...describedOf(r.manifest),
    version: r.latest,
    hash: r.hash,
    size: r.size,
    // downloads: a package file or a shadcn item, once per IP a day (counts.ts)
    imports: r.imports,
    projects: r.projects ?? 0,
    // loads of its components as ES modules (/m/): every view of a page that imports one; no ranking reads it
    module_loads: Number(r.module_loads ?? 0),
    favorites: r.favorites ?? 0,
    // downloads in the last 7 days, on the hot and rising rankings
    ...(r.recent !== undefined ? { recent: Number(r.recent ?? 0) } : {}),
    listed: r.listed === undefined ? true : !!r.listed,
    // private: reachable by its URLs, in no list until a publication request is approved (review.ts)
    visibility: r.visibility === 'private' ? 'private' : 'public',
    ...(r.review ? { review: String(r.review) } : {}),
    publisher: r.owner === 'moga' ? { name: 'MOGA' } : r.owner ? { name: r.owner_name || 'someone', avatar: avatarUrl(r, base) } : undefined,
    updated: r.updated_at,
    // a cover the publisher chose stands for both themes; otherwise the ones packed with the version
    previews: r.cover
      ? { light: `${base}/v1/${String(r.cover)}`, dark: `${base}/v1/${String(r.cover)}` }
      : Object.fromEntries(previews.map((p) => [p.replace('.png', ''), `${base}/v1/previews/${r.hash}/${p}`])),
    ...(r.cover ? { cover: true } : {}),
    // the same covers 640 pixels wide as WebP, for a card (ops/thumb.ts); none for one published before them
    ...thumbsOf(r, base),
    // each picture's blurred stand-in (a ThumbHash in base64), shown until the picture has loaded
    ...placeholdersOf(r),
  };
};

/** The card's thumbnails: a chosen cover's for both themes, else the packed covers', each URL naming its content
 * (?v=), as the Hub serves them for good. */
const thumbsOf = (r: Row, base: string): { thumbs?: { light?: string; dark?: string } } => {
  if (r.cover) return r.cover_thumb ? { thumbs: { light: `${base}/v1/${String(r.cover_thumb)}`, dark: `${base}/v1/${String(r.cover_thumb)}` } } : {};
  const t = r.thumbs ? (JSON.parse(String(r.thumbs)) as Record<string, string>) : {};
  const out = Object.fromEntries(
    Object.entries(t)
      .filter(([theme]) => theme === 'light' || theme === 'dark')
      .map(([theme, v]) => [theme, `${base}/v1/previews/${r.hash}/${thumbFile(theme)}?v=${v}`]),
  );
  return Object.keys(out).length ? { thumbs: out } : {};
};

/** The card's placeholders: a chosen cover's for both themes (none when it has none), else the packed covers'. */
const placeholdersOf = (r: Row): { placeholders?: Record<string, string> } => {
  if (r.cover) return r.cover_placeholder ? { placeholders: { light: String(r.cover_placeholder), dark: String(r.cover_placeholder) } } : {};
  const p = r.placeholders ? (JSON.parse(String(r.placeholders)) as Record<string, string>) : {};
  return Object.keys(p).length ? { placeholders: p } : {};
};

const DAY = 86_400_000;
/** The UTC day `back` days before now, as YYYY-MM-DD (the downloads table's day). */
export const dayOf = (back = 0, at = Date.now()) => new Date(at - back * DAY).toISOString().slice(0, 10);

/** How search may order packages. Hot and rising read the per-day downloads, as the Tobs Marketplace does with its
 * install receipts: hot is downloads in the last 7 days (ties: favorites, then all downloads); rising is the gain over
 * the 7 days before, for packages with at least RISING_FLOOR downloads this week and more than the week before. */
export const RANKINGS = ['updated', 'new', 'hot', 'rising', 'downloads', 'favorites'] as const;
export type Ranking = (typeof RANKINGS)[number];
export const RISING_FLOOR = 3;
export const ORDER: Record<Ranking, string> = {
  updated: 'p.updated_at DESC, p.name',
  new: 'p.created_at DESC, p.name',
  hot: 'recent DESC, p.favorites DESC, p.imports DESC, p.name',
  rising: 'recent - earlier DESC, recent DESC, p.name',
  downloads: 'p.imports DESC, p.favorites DESC, p.name',
  favorites: 'p.favorites DESC, p.imports DESC, p.name',
};

/** What hot and rising add to a search: the downloads of the last 7 days (recent) and the 7 before (earlier). */
export const rankedJoin = (sort: Ranking) =>
  sort === 'hot' || sort === 'rising'
    ? {
        cols: ', coalesce(d.recent, 0) AS recent, coalesce(d.earlier, 0) AS earlier',
        join: `LEFT JOIN (SELECT name, sum(CASE WHEN day >= ? THEN count ELSE 0 END) AS recent, sum(CASE WHEN day < ? THEN count ELSE 0 END) AS earlier
              FROM downloads WHERE day >= ? GROUP BY name) d ON d.name = p.name`,
        binds: [dayOf(6), dayOf(6), dayOf(13)],
      }
    : { cols: '', join: '', binds: [] as string[] };

/** A component package's description from its manifest (ops/package-format.ts Described), as a card's `described`. */
function describedOf(manifest: unknown): { described?: string } {
  try {
    const m = JSON.parse(String(manifest ?? '{}')) as { kind?: string; described?: { text?: unknown } };
    return m.kind === 'component' && typeof m.described?.text === 'string' ? { described: m.described.text } : {};
  } catch {
    return {};
  }
}

/** Most words of a search that count, and most ways of saying each: D1 takes 100 bound values a query. */
const MOST_WORDS = 8;
const MOST_WAYS = 7;
const BREAKS = ['-', '/', '@', '_', '.', ',', ':', ';', '(', ')', '"', "'", '\n'];
const plain = (s: string) =>
  BREAKS.reduce((t, c) => t.replaceAll(c, ' '), s.toLowerCase())
    .replace(/ +/g, ' ')
    .trim();
const HAN = /\p{Script=Han}/u;

/** How many of a search's words a text holds, as SQL over `fields` (SQL text expressions), with its bound values: a
 * sentence finds what holds any of its words, and what holds most of them comes first (order by it, then the ranking).
 * A word is found by the start of a word of the text ("launch" finds launches, "ui" not build), a Chinese one anywhere,
 * and by any word that asks for the same (ops/search-words.ts). No words: 1, everything. */
export function wordsHeld(q: string, fields: string[]): { sql: string; binds: string[] } {
  const asked = askedFor(q)
    .map((ways) => [...new Set(ways.map(plain).filter(Boolean))].slice(0, MOST_WAYS))
    .filter((ways) => ways.length)
    .slice(0, MOST_WORDS);
  if (!asked.length) return { sql: '1', binds: [] };
  const joined = `' ' || ${fields.map((f) => `coalesce(${f}, '')`).join(` || ' ' || `)}`;
  const text = BREAKS.reduce((t, c) => `replace(${t}, ${c === '\n' ? 'char(10)' : `'${c.replace("'", "''")}'`}, ' ')`, `lower(${joined})`);
  const held = asked.map((ways) => `(${ways.map(() => 'instr(t, ?) > 0').join(' OR ')})`).join(' + ');
  return { sql: `(SELECT ${held} FROM (SELECT ${text} AS t))`, binds: asked.flat().map((w) => (HAN.test(w) ? w : ` ${w}`)) };
}
