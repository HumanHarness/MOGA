// The files a TSX file names, by path, wherever it writes one: an element's attribute, a component's parameter or its
// default, a shared value. Text a person reads is not a name, whatever it says.
import type { TsxEl, TsxTree } from './tsx-tree.ts';

const LITERAL = /"(?:[^"\\\n]|\\.)*"|'(?:[^'\\\n]|\\.)*'/g;
/** Attributes whose text is read or drawn, never opened as a file. */
const WORDS = new Set(['text', 'label', 'title']);

/** The project media file a text names (`media/…`, a leading slash dropped), or null. One that goes back up a folder is
 * none: whoever copies what a composition names would write outside the project with it. */
export function mediaPath(text: string): string | null {
  const m = text.replace(/^\//, '');
  return m.startsWith('media/') && !m.includes('..') ? m : null;
}

/** The project media files a page's HTML names, wherever it writes them (`../../media/a.png` names media/a.png). */
export const pageMedia = (html: string): string[] => [...new Set([...html.matchAll(/\bmedia\/[^"'`()<>?#\\\n]+/g)].flatMap(([m]) => mediaPath(m) ?? []))];

/** The source with each whole string literal that `to` gives another name for written as that name. */
function literals(src: string, to: (name: string) => string | undefined): string {
  return src.replace(LITERAL, (raw) => {
    const inner = raw.slice(1, -1);
    if (!inner.includes('/')) return raw;
    let name: string;
    try {
      name = JSON.parse(`"${raw[0] === "'" ? inner.replace(/\\'/g, "'").replace(/(?<!\\)"/g, '\\"') : inner}"`) as string;
    } catch {
      return raw;
    }
    const next = to(name);
    return next === undefined || next === name ? raw : JSON.stringify(next);
  });
}

/** The tree with every file it names that `to` gives another name for named so; the tree itself when there is none. */
export function renameMedia(tree: TsxTree, to: (name: string) => string | undefined): TsxTree {
  const el = (e: TsxEl): TsxEl => {
    let attrs = e.attrs;
    for (const [k, src] of Object.entries(e.attrs)) {
      const next = WORDS.has(k) ? src : literals(src, to);
      if (next !== src) attrs = { ...attrs, [k]: next };
    }
    const children = e.children.map(el);
    return attrs === e.attrs && children.every((c, i) => c === e.children[i]) ? e : { ...e, attrs, children };
  };
  const root = tree.root.map(el);
  const tops = tree.tops.map((t) => {
    const src = t.id.startsWith('import:') ? t.src : literals(t.src, to);
    return src === t.src ? t : { ...t, src };
  });
  const same = root.every((e, i) => e === tree.root[i]) && tops.every((t, i) => t === tree.tops[i]);
  return same ? tree : { ...tree, tops, root };
}

/** Part of a TSX file's tree, as live sync changes it (path: where it goes), with the files it names named so. */
export function renameInValue(path: string[], v: unknown, to: (name: string) => string | undefined): unknown {
  const walk = (x: unknown, key: string): unknown => {
    if (typeof x === 'string') return WORDS.has(key) ? x : literals(x, to);
    if (Array.isArray(x)) return x.map((y) => walk(y, key));
    if (!x || typeof x !== 'object') return x;
    return Object.fromEntries(Object.entries(x).map(([k, y]) => [k, walk(y, k)]));
  };
  return walk(v, path.at(-1) ?? '');
}

/** Every string of part of a TSX file's tree that may name a file. */
export function namesIn(path: string[], v: unknown): string[] {
  const out: string[] = [];
  renameInValue(path, v, (name) => (out.push(name), undefined));
  return out;
}

/** An entry of the media table, as far as where its file is goes. */
export type Placed = { path: string; was?: string[]; bytes: number; hash: string };

/** Where the file that was at a path is now, for each path the table has no file at. another: whether some other file is
 * there all the same, put there by hand since: a name there means that one. */
export function leftPlaces(entries: Iterable<Placed>, another: (path: string, e: Placed) => boolean): Map<string, string> {
  const all = [...entries];
  const here = new Set(all.map((e) => e.path));
  const out = new Map<string, string>();
  const twice = new Set<string>();
  for (const e of all)
    for (const old of e.was ?? []) {
      if (here.has(old)) continue;
      // two files were there in turn: which one a late name means cannot be told, and lint says it is missing
      if (out.has(old)) twice.add(old);
      if (!another(old, e)) out.set(old, e.path);
    }
  for (const old of twice) out.delete(old);
  return out;
}

/** How many old places an entry keeps: enough for a name that comes late from another copy. */
const WAS = 16;
/** Where a file now at `path` was: the places it is known to have been at, the newest last. */
export const wasAt = (path: string, ...places: string[][]) =>
  [...new Set(places.flat().reverse())]
    .reverse()
    .filter((p) => p !== path)
    .slice(-WAS);

/** Every file the tree names under media/ or as a linked video beside the project, with the element that names it (none: a parameter's default or a shared value). */
export function mediaNames(tree: TsxTree): { element?: string; name: string }[] {
  const out: { element?: string; name: string }[] = [];
  const read = (src: string, element?: string) =>
    literals(src, (name) => {
      if (/^\/?media\/[^\0]+$/.test(name) || /^\.\.\/.+\.[a-z0-9]+$/i.test(name)) out.push({ ...(element ? { element } : {}), name });
      return undefined;
    });
  const el = (e: TsxEl) => {
    for (const [k, src] of Object.entries(e.attrs)) if (!WORDS.has(k)) read(src, e.id);
    e.children.forEach(el);
  };
  tree.root.forEach(el);
  for (const t of tree.tops) if (!t.id.startsWith('import:')) read(t.src);
  return out;
}
