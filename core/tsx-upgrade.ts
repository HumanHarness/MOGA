// TSX files written in an earlier format, in today's (docs/decisions/tsx-format.md#versions): each step after the format
// they say, in order. Pure.
//
// - 1.0 → 2.0 (tsx-migrate.ts, #1815): every layer has a time of its own;
// - 2.0 → 3.0 (tsx-folders.ts, #1847): a `<Group>` is a folder of the timeline, what it did is on layers and in files.

import type { TsxEl, TsxTree } from './tsx-tree.ts';
import { foldersOnly } from './tsx-folders.ts';
import { joinGroups } from './tsx-join.ts';
import { migrateTree } from './tsx-migrate.ts';

/** The format a project is written in when moga.json says none (tsx-format.md#versions). */
export const FIRST_FORMAT = '1.0';
/** The format this MOGA writes. */
export const FORMAT = '3.0';

/** The format a project's moga.json (or a source package's `engine`) says its files are written in. */
export const formatOf = (said: unknown): string => (typeof said === 'string' ? said : FIRST_FORMAT);

const major = (format: string) => Number(format.split('.')[0]);

/** Whether files that say this format are to be written in today's. */
export const behind = (said: unknown): boolean => major(formatOf(said)) < major(FORMAT);

/** A file of a project or a package: its path in it, and its tree. */
export type TsxFile = { path: string; tree: TsxTree };

export type Moved = { ids: string[]; tag?: string; file: string };

export type Upgraded = {
  /** the files given and those written for them, each before the one that imports it */
  files: TsxFile[];
  /** what could not be carried over, by file */
  notes: string[];
  /** where an element is now, by the ids from under its file's root as they were: its ids, its tag when it is there, and
   * the file it is written in */
  moved: (path: string, ids: string[]) => Moved;
};

const folderOf = (path: string) => path.slice(0, path.lastIndexOf('/') + 1);

/** Where the files written for one go: beside it in a folder of its name, so what a folder or a package offers is still
 * the files at its top, and a composition's are read, synced and kept in the history as it is. */
const partsOf = (path: string) => `${path.slice(0, -'.tsx'.length)}/`;

/** A path from the project (`components/dot.tsx`) as a file in `folder` imports it, and back. */
function relative(folder: string, path: string): string {
  const from = folder.split('/').slice(0, -1);
  const to = path.split('/');
  let same = 0;
  while (same < from.length && same < to.length - 1 && from[same] === to[same]) same++;
  const up = from.length - same;
  return (up ? '../'.repeat(up) : './') + to.slice(same).join('/');
}
function resolved(folder: string, spec: string): string {
  const out = folder.split('/').slice(0, -1);
  for (const p of spec.split('/')) {
    if (p === '..' && out.length && out.at(-1) !== '..') out.pop();
    else if (p !== '.') out.push(p);
  }
  return out.join('/');
}

/** The file with what it imports from beside it (`./` and `../`) named from where it is now; `at`: where a file is
 * that was written for one. */
function placedIn(tree: TsxTree, was: string, now: string, at: Map<string, string>): TsxTree {
  const tops = tree.tops.map((t) => {
    const spec = /^import\b[^"']*["'](\.[^"']*)["']/.exec(t.src)?.[1];
    if (!spec) return t;
    const file = resolved(was, spec);
    const to = relative(now, at.get(file) ?? file);
    return to === spec ? t : { ...t, id: `import:${to}`, src: t.src.replace(/(["'])\.[^"']*\1/, () => JSON.stringify(to)) };
  });
  return { ...tree, tops };
}

/** Files of the format `said`, in today's. beside: the other `.tsx` files where they are, whose names are taken. */
export function upgrade(files: TsxFile[], said: unknown, beside: Iterable<string> = []): Upgraded {
  const from = major(formatOf(said));
  const taken = new Set([...files.map((f) => f.path), ...beside]);
  const out: TsxFile[] = [];
  const notes: string[] = [];
  for (const { path, tree } of files) {
    let now = tree;
    const note = (all: string[]) => notes.push(...all.map((n) => `${path}: ${n}`));
    if (from < 2) {
      const r = migrateTree(now);
      note(r.notes);
      now = r.tree;
    }
    if (from < 3) {
      const folder = folderOf(path);
      const parts = partsOf(path);
      const home = path.slice(folder.length, -'.tsx'.length);
      const names = [...taken].filter((f) => folderOf(f) === parts).map((f) => f.slice(parts.length, -'.tsx'.length));
      const r = foldersOnly(joinGroups(now), home, names);
      note(r.notes);
      const placed = (name: string) => `${parts}${name.slice(home.length + 1)}.tsx`;
      const at = new Map(r.made.map((m) => [`${folder}${m.name}.tsx`, placed(m.name)]));
      for (const m of r.made) {
        const made = placed(m.name);
        taken.add(made);
        out.push({ path: made, tree: placedIn(m.tree, folder, parts, at) });
      }
      now = r.made.length ? placedIn(r.tree, folder, folder, at) : r.tree;
    }
    out.push({ path, tree: now });
  }
  const given = new Set(files.map((f) => f.path));
  const byPath = new Map(out.map((f) => [f.path, f.tree]));
  return { files: out, notes, moved: (path, ids) => moved((p) => (given.has(p) ? undefined : byPath.get(p)), path, byPath.get(path), ids) };
}

/** The file of the project a tag draws. */
function drawnBy(tree: TsxTree, path: string, tag: string): string | undefined {
  for (const t of tree.tops) {
    const m = /^import\s+([\w$]+)\s+from\s+["'](\.[^"']+)["']/.exec(t.src);
    if (m?.[1] === tag) return resolved(folderOf(path), m[2]!);
  }
  return undefined;
}

/** A path of ids as it is once its file is upgraded. An id that is there no more (a clock group taken away, a folder
 * that became the root of a file of its own) is left out where what it held is found, what was put between two (a layer
 * around what a mask shows) is written in, and what went into a file of its own is under what draws that file. */
function moved(made: (path: string) => TsxTree | undefined, path: string, tree: TsxTree | undefined, ids: string[]): Moved {
  if (!tree) return { ids, file: path };
  /** what an element holds, in the file it is in: its own, or that of the file written for it */
  const held = ({ el, file, at }: Place): Place[] => {
    const into = drawnBy(at, file, el.tag);
    const inner = into && made(into);
    if (!inner) return el.children.map((c) => ({ el: c, file, at }));
    return (inner.root[0]?.children ?? []).map((c) => ({ el: c, file: into, at: inner }));
  };
  /** down to the nearest element of that id */
  const pathTo = (from: Place, id: string): Place[] | undefined => {
    let level = held(from).map((p) => [p]);
    while (level.length) {
      const hit = level.find((p) => p.at(-1)!.el.id === id);
      if (hit) return hit;
      level = level.flatMap((p) => held(p.at(-1)!).map((c) => [...p, c]));
    }
    return undefined;
  };
  const out: Place[] = [];
  let here: Place = { el: tree.root[0]!, file: path, at: tree };
  for (const [k, id] of ids.entries()) {
    const found = pathTo(here, id) ?? pathTo(here, `${id}-sound`);
    if (found) {
      out.push(...found);
      here = found.at(-1)!;
      // a folder a layer has no place for: the layer
    } else if (ids[k + 1] === undefined && !out.length) return { ids, file: path };
  }
  return { ids: out.map((p) => p.el.id), tag: here.el.tag, file: here.file };
}

/** An element, and the file it is written in. */
type Place = { el: TsxEl; file: string; at: TsxTree };
