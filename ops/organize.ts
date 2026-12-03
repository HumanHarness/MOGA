// Folders (DP1): compositions, assets, references, templates and judged examples filed in folders, as in After
// Effects' Project panel. A folder is a path ("片头/卡片"); an item sits in one folder or at the top. Kept in
// library/folders.json { folders: string[], items: { "<kind>:<name>": folder } }; moving to SQLite makes the folder a
// parent id without changing the operations.
import fs from 'node:fs';
import path from 'node:path';
import type { Project } from './project.ts';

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
type Store = { folders: string[]; items: Record<string, string> };

const SEG = /^[^/\\\0]{1,64}$/;
const file = (p: Project) => path.join(p.dir, 'library', 'folders.json');
const load = (p: Project): Store => (fs.existsSync(file(p)) ? JSON.parse(fs.readFileSync(file(p), 'utf8')) : { folders: [], items: {} });
const save = (p: Project, s: Store) => {
  fs.mkdirSync(path.dirname(file(p)), { recursive: true });
  s.folders = [...new Set(s.folders)].sort();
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

/** Forgets an item that was deleted. */
export function forget(p: Project, i: Item) {
  const s = load(p);
  if (!(keyOf(i) in s.items)) return;
  delete s.items[keyOf(i)];
  save(p, s);
}

/** Every item filed in a folder or any folder below it. */
export function itemsIn(p: Project, f: string): Item[] {
  const a = folderPath(f);
  return Object.entries(load(p).items)
    .filter(([, v]) => v === a || v.startsWith(a + '/'))
    .map(([k]) => ({ kind: k.slice(0, k.indexOf(':')) as Kind, name: k.slice(k.indexOf(':') + 1) }));
}

/** An item that got a new name (a media file moved on disk) stays in its folder. */
export function renamed(p: Project, from: Item, to: Item) {
  const s = load(p);
  const at = s.items[keyOf(from)];
  if (at === undefined) return;
  delete s.items[keyOf(from)];
  s.items[keyOf(to)] = at;
  save(p, s);
}
