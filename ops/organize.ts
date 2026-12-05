// Folders (DP1): compositions, assets, references, templates and judged examples filed in folders, as in After
// Effects' Project panel. A folder is a path ("片头/卡片"); an item sits in one folder or at the top. Kept in
// library/folders.json { folders: string[], items: { "<kind>:<name>": folder }, tags: { "<kind>:<name>": tag[] } };
// moving to SQLite makes the folder a parent id without changing the operations. An item's tags are kept here, beside
// where it is filed, rather than in the item: tagging a component must not change its content hash (an imported copy
// would read as changed) nor make its description stale, and every kind of item is tagged the same way.
import fs from 'node:fs';
import path from 'node:path';
import type { Project } from './project.ts';
import { normaliseTags, TAGS_PER_ITEM } from './tags.ts';

export const KINDS = [
  'composition',
  'asset',
  'component',
  'reference',
  'media',
  'codebase',
  'code',
  'site',
  'document',
  'token',
  'template',
  'skill',
  'rule',
  'example',
] as const;
export type Kind = (typeof KINDS)[number];
export type Item = { kind: Kind; name: string };
type Store = {
  folders: string[];
  items: Record<string, string>;
  tags?: Record<string, string[]>;
};

const SEG = /^[^/\\\0]{1,64}$/;
const file = (p: Project) => path.join(p.dir, 'library', 'folders.json');
const load = (p: Project): Store => (fs.existsSync(file(p)) ? JSON.parse(fs.readFileSync(file(p), 'utf8')) : { folders: [], items: {} });
const save = (p: Project, s: Store) => {
  fs.mkdirSync(path.dirname(file(p)), { recursive: true });
  s.folders = [...new Set(s.folders)].sort();
  if (s.tags) {
    s.tags = Object.fromEntries(
      Object.entries(s.tags)
        .filter(([, v]) => v.length)
        .sort(([a], [b]) => a.localeCompare(b)),
    );
    if (!Object.keys(s.tags).length) delete s.tags;
  }
  fs.writeFileSync(file(p), JSON.stringify(s, null, 2) + '\n');
};
export const keyOf = (i: Item) => `${i.kind}:${i.name}`;

/** "a / b/" → "a/b"; each part is checked. "" is the top. */
export function folderPath(f: string): string {
  const parts = f
    .split('/')
    .map((x) => x.trim())
    .filter(Boolean);
  for (const x of parts) if (!SEG.test(x) || x === '.' || x === '..') throw new Error(`invalid folder name "${x}"`);
  return parts.join('/');
}
const parentsOf = (f: string) => f.split('/').map((_, k, a) => a.slice(0, k + 1).join('/'));

export const folders = (p: Project) => load(p).folders;
/** The folder an item is filed in ("" at the top). */
export const folderOf = (p: Project, i: Item) => load(p).items[keyOf(i)] ?? '';
export const filed = (p: Project) => load(p).items;

export function makeFolder(p: Project, f: string): string {
  const s = load(p);
  const at = folderPath(f);
  if (!at) throw new Error('name the folder');
  s.folders.push(...parentsOf(at));
  save(p, s);
  return at;
}

/** Files items in a folder ("" takes them back to the top); the folder is made if it is new. */
export function moveTo(p: Project, items: Item[], f: string) {
  const s = load(p);
  const at = folderPath(f);
  if (at) s.folders.push(...parentsOf(at));
  for (const i of items) {
    if (at) s.items[keyOf(i)] = at;
    else delete s.items[keyOf(i)];
  }
  save(p, s);
  return { folder: at, moved: items.map(keyOf) };
}

/** Renames (or moves) a folder with everything under it. */
export function renameFolder(p: Project, from: string, to: string) {
  const s = load(p);
  const a = folderPath(from),
    b = folderPath(to);
  if (!s.folders.includes(a)) throw new Error(`folder "${a}" not found`);
  if (!b || b === a || b.startsWith(a + '/')) throw new Error(`cannot rename "${a}" to "${b}"`);
  const re = (x: string) => (x === a ? b : x.startsWith(a + '/') ? b + x.slice(a.length) : x);
  s.folders = [...s.folders.map(re), ...parentsOf(b)];
  for (const k of Object.keys(s.items)) s.items[k] = re(s.items[k]);
  save(p, s);
  return b;
}

/** Removes a folder and the ones under it; what was filed there moves up to its parent. Nothing is deleted. */
export function removeFolder(p: Project, f: string) {
  const s = load(p);
  const a = folderPath(f);
  if (!s.folders.includes(a)) throw new Error(`folder "${a}" not found`);
  const up = a.includes('/') ? a.slice(0, a.lastIndexOf('/')) : '';
  s.folders = s.folders.filter((x) => x !== a && !x.startsWith(a + '/'));
  for (const [k, v] of Object.entries(s.items))
    if (v === a || v.startsWith(a + '/')) {
      if (up) s.items[k] = up;
      else delete s.items[k];
    }
  save(p, s);
  return { removed: a, movedTo: up };
}

/** Forgets an item that was deleted: where it was filed and its tags. */
export function forget(p: Project, i: Item) {
  const s = load(p);
  const k = keyOf(i);
  if (!(k in s.items) && !s.tags?.[k]) return;
  delete s.items[k];
  if (s.tags) delete s.tags[k];
  save(p, s);
}

/** Every tagged item's tags, by "<kind>:<name>". */
export const tagged = (p: Project): Record<string, string[]> => load(p).tags ?? {};

/** Changes items' tags: set replaces them, add puts new ones after them, remove takes some away. Every tag is
 * normalised (tags.ts); an item keeps at most TAGS_PER_ITEM. Answers each item's tags as they are now. */
export function tag(p: Project, items: Item[], change: { set?: unknown; add?: unknown; remove?: unknown }): Record<string, string[]> {
  const s = load(p);
  const tags = (s.tags ??= {});
  const gone = new Set(normaliseTags(change.remove, Infinity));
  const out: Record<string, string[]> = {};
  for (const i of items) {
    const k = keyOf(i);
    const was = change.set !== undefined ? normaliseTags(change.set, Infinity) : (tags[k] ?? []);
    tags[k] = normaliseTags(
      [...was, ...normaliseTags(change.add, Infinity)].filter((t) => !gone.has(t)),
      TAGS_PER_ITEM,
    );
    out[k] = tags[k];
  }
  save(p, s);
  return out;
}

/** Every item filed in a folder or any folder below it. */
export function itemsIn(p: Project, f: string): Item[] {
  const a = folderPath(f);
  return Object.entries(load(p).items)
    .filter(([, v]) => v === a || v.startsWith(a + '/'))
    .map(([k]) => ({
      kind: k.slice(0, k.indexOf(':')) as Kind,
      name: k.slice(k.indexOf(':') + 1),
    }));
}

/** An item that got a new name (a media file moved on disk, a composition renamed) stays in its folder with its tags. */
export function renamed(p: Project, from: Item, to: Item) {
  const s = load(p);
  const [a, b] = [keyOf(from), keyOf(to)];
  const at = s.items[a];
  const tags = s.tags?.[a];
  if (at === undefined && !tags) return;
  if (at !== undefined) {
    delete s.items[a];
    s.items[b] = at;
  }
  if (tags && s.tags) {
    delete s.tags[a];
    s.tags[b] = tags;
  }
  save(p, s);
}
