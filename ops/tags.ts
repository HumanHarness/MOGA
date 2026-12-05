// Tags (DP1): short free words a person or the agent puts on a library item ("lower-third", "minimal", "片头") so the
// library filters by them and, once published, the Marketplace finds and groups the package by them. One spelling
// for everyone: the project's store, a package's manifest and the Hub all keep a tag as normaliseTag writes it, so the
// same tag typed twice, or by two people, is one tag. Pure, so the Hub reads tags exactly as a project writes them.

/** Longest tag, in characters. */
export const TAG_MAX = 24;
/** Most tags an item keeps. */
export const TAGS_PER_ITEM = 8;
/** Most tags the agent gives one item in a call (people may add more, up to TAGS_PER_ITEM). */
export const AGENT_TAGS = 5;

/** One tag as everyone keeps it: trimmed, lowercase (Latin letters), spaces and underscores as one hyphen, no leading
 * # or punctuation at the ends, at most TAG_MAX characters. Any language. Empty when nothing is left. */
export function normaliseTag(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  const t = raw
    .normalize('NFKC')
    .trim()
    .replace(/^#+/, '')
    .toLowerCase()
    .replace(/[\s_]+/g, '-')
    .replace(/[,;#"'`<>]/g, '')
    .replace(/-{2,}/g, '-')
    .replace(/^[-.]+|[-.]+$/g, '');
  return [...t].slice(0, TAG_MAX).join('').replace(/-+$/, '');
}

/** Tags as everyone keeps them: each normalised, none twice, in the order given, at most max. A string is split on
 * commas (the Hub's old public projects kept "a, b, c"). */
export function normaliseTags(raw: unknown, max = TAGS_PER_ITEM): string[] {
  const list = typeof raw === 'string' ? raw.split(/[,，、]/) : Array.isArray(raw) ? raw : [];
  const out: string[] = [];
  for (const r of list) {
    const t = normaliseTag(r);
    if (t && !out.includes(t)) out.push(t);
    if (out.length >= max) break;
  }
  return out;
}

/** A package's tags: its own first, then the tags its items share most, at most max. */
export function packageTags(own: unknown, items: string[][], max = TAGS_PER_ITEM): string[] {
  const n = new Map<string, number>();
  for (const it of items) for (const t of new Set(normaliseTags(it))) n.set(t, (n.get(t) ?? 0) + 1);
  const ranked = [...n].sort((a, b) => b[1] - a[1]).map(([t]) => t);
  return normaliseTags([...normaliseTags(own), ...ranked], max);
}

/** The tags a package's manifest (moga-package.json, or its JSON text) gives it: its own, else what its items carry, the
 * most shared first. */
export function manifestTags(manifest: unknown): string[] {
  let m: { tags?: unknown; items?: { tags?: unknown }[] } | null;
  try {
    m = (typeof manifest === 'string' ? JSON.parse(manifest) : manifest) as typeof m;
  } catch {
    return [];
  }
  if (!m || typeof m !== 'object') return [];
  if (Array.isArray(m.tags) && m.tags.length) return normaliseTags(m.tags);
  return packageTags(
    [],
    (Array.isArray(m.items) ? m.items : []).map((i) => (Array.isArray(i?.tags) ? (i.tags as string[]) : [])),
  );
}
