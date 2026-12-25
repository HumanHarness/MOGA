// Folders (DP1): compositions, assets, references, templates and judged examples filed in folders, as in After
// Effects' Project panel. A folder is a path ("片头/卡片"); an item sits in one folder or at the top. Kept in
// library/folders.json { folders: string[], items: { "<kind>:<name>": folder }, tags: { "<kind>:<name>": tag[] } };
// moving to SQLite makes the folder a parent id without changing the operations. An item's tags are kept here, beside
// where it is filed, rather than in the item: tagging a component must not change its content hash (an imported copy
// would read as changed) nor make its description stale, and every kind of item is tagged the same way.
// A media file or a linked video is kept there by its id ("media:logo", ops/media-ids.ts), so it stays filed and tagged
// where another device moves it meanwhile (docs/decisions/sync.md#moved-files); everything here, and everyone who asks,
// names it by its path. One that has no id yet is kept by its path, and by its id once it has one and this is written.
import fs from 'node:fs';
import path from 'node:path';
import type { Project } from './project.ts';
import { normaliseTags, TAGS_PER_ITEM } from './tags.ts';
import { idOf, mediaIdAt, mediaTable, MEDIA_ID } from './media-ids.ts';

import { KINDS, type Kind } from '../core/library.ts';
import { coded } from '../core/error-code.ts';
import { jsonText } from '../core/json-tables.ts';
import { writeFileAtomic } from './write-atomic.ts';
export { KINDS, type Kind };
export type Item = { kind: Kind; name: string };
type Store = {
  folders: string[];
  items: Record<string, string>;
  tags?: Record<string, string[]>;
};

const SEG = /^[^/\\\0]{1,64}$/;
/** A project's folder is all this needs of it. */
type At = Pick<Project, 'dir'>;
const file = (p: At) => path.join(p.dir, 'library', 'folders.json');
/** The entries of a map in the file, by the path each file has now instead of its id. One kept by its path too is the one
 * its id has: it was written later. */
const byPath = (p: At) => {
  const table = mediaTable(p.dir);
  return <T>(m: Record<string, T>): Record<string, T> => {
    const named = new Map<string, T>();
    const out: Record<string, T> = {};
    for (const [k, v] of Object.entries(m)) {
      const [kind, name] = split(k);
      const at = isFile(kind) && MEDIA_ID.test(name) ? table[name]?.path : undefined;
      if (at) named.set(`${kind}:${at}`, v);
      else out[k] = v;
    }
    return { ...out, ...Object.fromEntries(named) };
  };
};
const byId = <T>(p: At, m: Record<string, T>): Record<string, T> =>
  Object.fromEntries(
    Object.entries(m).map(([k, v]) => {
      const [kind, name] = split(k);
      const id = isFile(kind) ? mediaIdAt(p.dir, name) : undefined;
      return [id ? `${kind}:${id}` : k, v];
    }),
  );
const split = (k: string) => [k.slice(0, k.indexOf(':')), k.slice(k.indexOf(':') + 1)] as const;
const isFile = (kind: string) => kind === 'media' || kind === 'reference';
/** Gives the files among these an id where they have none, before they are filed or tagged: kept by it from the first.
 * A path that names no file is refused: another device moved or deleted it while this was asked for, and what is said of
 * that path would be of no file, or of the next one brought in there. */
const identify = (p: At, items: Item[]) => {
  for (const i of items)
    if (isFile(i.kind) && !idOf(p.dir, i.name))
      throw coded('media/missing', { name: i.name }, `${i.name} is not on this device: it was moved or deleted, or is still on its way here`);
};
/** A folder with something filed in it is there, listed or not: in a synced project another copy may remove or rename a
 * folder while this one files an item in it, and the item keeps its place (docs/decisions/sync.md#index-files). */
const load = (p: At): Store => {
  if (!fs.existsSync(file(p))) return { folders: [], items: {} };
  const s = JSON.parse(fs.readFileSync(file(p), 'utf8')) as Partial<Store>;
  const paths = byPath(p);
  const items = paths(s.items ?? {});
  const listed = new Set([...(s.folders ?? []), ...Object.values(items).flatMap(parentsOf)]);
  return { ...s, items, ...(s.tags ? { tags: paths(s.tags) } : {}), folders: listed.size === s.folders?.length ? s.folders : [...listed].sort() };
};
const save = (p: At, s: Store) => {
  fs.mkdirSync(path.dirname(file(p)), { recursive: true });
  s.folders = [...new Set(s.folders)].sort();
  if (s.tags) {
    // the map stays when its last tag goes: removed whole, it would take a tag another copy puts on meanwhile with it
    s.tags = Object.fromEntries(Object.entries(s.tags).filter(([, v]) => v.length));
  }
  const kept = { ...s, items: byId(p, s.items), ...(s.tags ? { tags: byId(p, s.tags) } : {}) };
  writeFileAtomic(file(p), jsonText('library/folders.json', kept));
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
export const filed = (p: At) => load(p).items;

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
  const at = folderPath(f);
  if (at) identify(p, items);
  const s = load(p);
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
export const tagged = (p: At): Record<string, string[]> => load(p).tags ?? {};

/** Changes items' tags: set replaces them, add puts new ones after them, remove takes some away. Every tag is
 * normalised (tags.ts); an item keeps at most TAGS_PER_ITEM. Answers each item's tags as they are now. */
export function tag(p: Project, items: Item[], change: { set?: unknown; add?: unknown; remove?: unknown }): Record<string, string[]> {
  if (change.set !== undefined || change.add !== undefined) identify(p, items);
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
  return (
    Object.entries(load(p).items)
      .filter(([, v]) => v === a || v.startsWith(a + '/'))
      .map(([k]) => ({
        kind: k.slice(0, k.indexOf(':')) as Kind,
        name: k.slice(k.indexOf(':') + 1),
      }))
      // an older project may have filed a kind the library no longer has (a website)
      .filter((i) => KINDS.includes(i.kind))
  );
}

/** An item that got a new name (a media file moved on disk, a composition renamed) stays in its folder with its tags. */
export function renamed(p: At, from: Item, to: Item) {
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

/** Drops what is kept by a path that no file is at and no id names: one brought in at such a path is another file, not
 * filed or tagged as the one that was there (moved by two devices at once, only one of the moves is where it went). What
 * is kept by an id stays, also one the media table does not have: its file may still be on its way here. */
export function forgetGone(p: At) {
  const s = load(p);
  const named = new Set(Object.values(mediaTable(p.dir)).map((e) => e.path));
  const gone = [...Object.keys(s.items), ...Object.keys(s.tags ?? {})].filter((k) => {
    const [kind, name] = split(k);
    return isFile(kind) && !MEDIA_ID.test(name) && !named.has(name) && !fs.existsSync(path.resolve(p.dir, name));
  });
  if (!gone.length) return;
  for (const k of gone) {
    delete s.items[k];
    delete s.tags?.[k];
  }
  save(p, s);
}
