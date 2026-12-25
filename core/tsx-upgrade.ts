// TSX files written in an earlier format, in today's (docs/decisions/tsx-format.md#versions): each step after the format
// they say, in order. Pure.
//
// - 1.0 → 2.0 (tsx-migrate.ts, #1815): every layer has a time of its own;
// - 2.0 → 3.0 (tsx-folders.ts, #1847): a `<Group>` is a folder of the timeline, what it did is on layers and in files;
// - 3.0 → 4.0 (tsx-point-text.ts, #2063): a `<Text>` without a width stands by the edge its `align` names;
// - 4.0 → 5.0 (page-domains-named.ts, #2521): moga.json names the domains the project's pages read from; the files are
//   as they were (project-format.ts).

import { FORMAT, formatOf, major } from './format-version.ts';
import type { TsxEl, TsxTree } from './tsx-tree.ts';
import { beyondFolder, foldersOnly, type Where } from './tsx-folders.ts';
import { joinGroups } from './tsx-join.ts';
import { inlineShared } from './tsx-shared.ts';
import { migrateTree } from './tsx-migrate.ts';
import { pointText } from './tsx-point-text.ts';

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

/** Files of the format `said`, in today's. beside: the other `.tsx` files where they are, whose names are taken. to: the
 * format to stop at, for a tree only some of whose rules are of an earlier one. */
export function upgrade(files: TsxFile[], said: unknown, beside: Iterable<string> = [], to: string = FORMAT): Upgraded {
  const from = major(formatOf(said));
  /** whether the step to this major is one of those asked for */
  const step = (k: number) => from < k && k <= major(to);
  const last = (tree: TsxTree) => (step(4) ? pointText(tree) : tree);
  const taken = new Set([...files.map((f) => f.path), ...beside]);
  const out: TsxFile[] = [];
  const notes: string[] = [];
  const followed = new Map<string, Followed>();
  for (const { path, tree } of files) {
    let now = tree;
    const note = (all: string[]) => notes.push(...all.map((n) => `${path}: ${n}`));
    if (step(2)) {
      const r = migrateTree(now);
      note(r.notes);
      now = r.tree;
    }
    if (step(3)) {
      const folder = folderOf(path);
      const parts = partsOf(path);
      const home = path.slice(folder.length, -'.tsx'.length);
      const names = [...taken].filter((f) => folderOf(f) === parts).map((f) => f.slice(parts.length, -'.tsx'.length));
      const r = foldersOnly(joinGroups(ownValues(now)), home, names);
      note(r.notes);
      followed.set(path, { tree: now, where: r.where, fileOf: (name) => placed(name) });
      const placed = (name: string) => `${parts}${name.slice(home.length + 1)}.tsx`;
      const at = new Map(r.made.map((m) => [`${folder}${m.name}.tsx`, placed(m.name)]));
      for (const m of r.made) {
        const made = placed(m.name);
        taken.add(made);
        out.push({ path: made, tree: last(placedIn(m.tree, folder, parts, at)) });
      }
      now = r.made.length ? placedIn(r.tree, folder, folder, at) : r.tree;
    }
    out.push({ path, tree: last(now) });
  }
  return { files: out, notes, moved: (path, ids) => moved(followed.get(path), path, ids) };
}

/** The file with the shared values (`opacity={fade}`) named in a group that did something written out there: what it
 * holds may go to a file of its own, where the `const` is not, or have its keys measured again. Elsewhere, and in plain
 * folders, a value stays shared. */
function ownValues(tree: TsxTree): TsxTree {
  const walk = (e: TsxEl): TsxEl => (beyondFolder(e).length ? inlineShared(tree, e) : { ...e, children: e.children.map(walk) });
  return { ...tree, root: tree.root.map(walk) };
}

/** A file on its way: its tree before its groups became folders, and where each element of it went. */
type Followed = { tree: TsxTree; where: (ids: string[]) => Where | undefined; fileOf: (made: string) => string };

/** A path of ids as it is once its file is upgraded: the element is looked for in the file before its groups became
 * folders, where a clock group of 1.0 taken away is left out and any id names the nearest under the one before it, and
 * is followed from there. One that is there no more (a folder in what became a layer) is the nearest around it. */
function moved(file: Followed | undefined, path: string, ids: string[]): Moved {
  if (!file) return { ids, file: path };
  /** down to the nearest element of that id */
  const pathTo = (from: TsxEl, id: string): TsxEl[] | undefined => {
    let level = from.children.map((c) => [c]);
    while (level.length) {
      const hit = level.find((p) => p.at(-1)!.id === id);
      if (hit) return hit;
      level = level.flatMap((p) => p.at(-1)!.children.map((c) => [...p, c]));
    }
    return undefined;
  };
  const was: TsxEl[] = [];
  for (const id of ids) was.push(...(pathTo(was.at(-1) ?? file.tree.root[0]!, id) ?? pathTo(was.at(-1) ?? file.tree.root[0]!, `${id}-sound`) ?? []));
  const at = file.where(was.map((e) => e.id));
  return at ? { ids: at.ids, tag: at.tag, file: at.made === undefined ? path : file.fileOf(at.made) } : { ids, file: path };
}
