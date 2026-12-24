// Where feedback points in a composition written in TSX (compositions/<name>.tsx), read from its file with no compiler:
// each element by the name edit_tsx and set_tsx_attr take (its id, or its path of ids where ids repeat), its tag, the
// lines that write it and its stretch on the film's clock (core/tsx-time.ts windowOf). ops/where.ts gives it to list_notes,
// inbox and trail as it gives a JSON composition's, and the agent's prompt (agent/tsx-pointed.ts) cites the lines the way
// a code tool cites a selection (issue #1749).
import { windowOf } from '../core/tsx-time.ts';
import { findElement } from '../core/tsx-attr.ts';
import type { TsxEl, TsxTree } from '../core/tsx-tree.ts';
import { tsxReader } from '../core/tsx-reader.ts';
import { valueOf } from '../core/tsx-values.ts';
import fs from 'node:fs';
import path from 'node:path';
import type { Project } from './project.ts';

/** Written in a composition but never drawn, so on no one's screen: notes, sections and markers, and a layer's wiring
 * (its Draw list and Output: core/node-edits.ts). */
const UNDRAWN = new Set(['Note', 'Section', 'Marker', 'Draw', 'Output']);

/** One element of a TSX composition: the name to edit it by (its id, or its ref where ids repeat), its ref as feedback
 * names it (its ids after the composition's, clock groups left out: core/tsx-world.ts), its tag, the path of ids from
 * the root (clock groups included, as findElement takes it), the lines that write it (from 1, both ends written on) and its stretch. */
export type TsxPlace = {
  name: string;
  ref: string;
  tag: string;
  path: string[];
  from: number;
  to: number;
  start: number;
  end: number;
  /** a composition or component it places, imported from another file: that file, from the project */
  src?: string;
  /** the file it is written in, when that is one the composition places: its name, `path` and lines are of that file */
  in?: TsxWhere;
};

/** The names of the TSX compositions in compositions/, with none that a JSON file of the same name already holds. */
export function tsxNames(project: Project): string[] {
  const dir = path.join(project.dir, 'compositions');
  const json = new Set(project.list('compositions'));
  return fs.existsSync(dir)
    ? fs
        .readdirSync(dir)
        .filter((f) => f.endsWith('.tsx'))
        .map((f) => f.slice(0, -4))
        .filter((n) => !json.has(n))
        .sort()
    : [];
}

/** A TSX composition read for where: its file, source, fps and every drawn element in the order written. */
export type TsxWhere = {
  file: string;
  source: string;
  tree: TsxTree;
  fps: number;
  duration: number;
  elements: TsxPlace[];
  /** the file one of its elements places, read the same way; none when it is not there or does not parse */
  open: (src: string) => TsxWhere | null;
};

/** The composition as a TsxWhere, or null when the project holds none of that name in TSX. Throws when it does not parse. */
export function tsxWhere(p: Project, composition: string): TsxWhere | null {
  // a composition is written in TSX when the project lists no JSON one of that name and the file is there (ops/tsx-list.ts)
  const file = path.join(p.dir, 'compositions', `${composition}.tsx`);
  if (p.list('compositions').includes(composition) || !fs.existsSync(file)) return null;
  return whereIn(p, `compositions/${composition}.tsx`);
}

function whereIn(p: Project, rel: string): TsxWhere {
  const file = path.join(p.dir, rel);
  const reader = tsxReader();
  const source = fs.readFileSync(file, 'utf8');
  const tree = reader.tree(source);
  const root = tree.root[0];
  if (!root) throw new Error(`${rel} holds no composition`);
  const lines = new Map(reader.lines(source).map((l) => [l.path.join('/'), l]));
  // what a tag places when it is imported (`import Intro from './intro.tsx'`): that file, from the project
  const imported = new Map<string, string>();
  for (const top of tree.tops) {
    const m = /^\s*import\s+([\w$]+)\s+from\s+["'](\.\.?\/[^"']+)["']/.exec(top.src);
    if (m) imported.set(m[1]!, path.posix.join(path.posix.dirname(rel), m[2]!));
  }
  const num = (el: TsxEl, k: string, d: number) => {
    const v = el.attrs[k] === undefined ? null : valueOf(el.attrs[k]);
    return v?.kind === 'number' ? v.n : d;
  };
  const all: { el: TsxEl; path: string[]; ref: string[] }[] = [];
  const walk = (els: TsxEl[], up: string[], named: string[]) => {
    for (const c of els) {
      if (UNDRAWN.has(c.tag)) continue;
      const el = c;
      const path = [...up, el.id];
      const ref = [...named, el.id];
      all.push({ el, path, ref });
      walk(el.children, path, ref);
    }
  };
  walk(root.children, [root.id], []);
  const ids = new Map<string, number>();
  for (const x of all) ids.set(x.el.id, (ids.get(x.el.id) ?? 0) + 1);
  const r3 = (x: number) => +x.toFixed(3);
  const elements = all.flatMap(({ el, path, ref }): TsxPlace[] => {
    // a component is as long as what places it lets it be
    const w = windowOf(tree, path, root.tag !== 'Composition');
    const l = lines.get(path.join('/'));
    if ('why' in w || !l) return [];
    const r = ref.join('/');
    const src = imported.get(el.tag);
    return [
      {
        name: ids.get(el.id) === 1 ? el.id : r,
        ref: r,
        tag: el.tag,
        path,
        from: l.from,
        to: l.to,
        start: r3(w.start),
        end: r3(w.end),
        ...(src ? { src } : {}),
      },
    ];
  });
  const opened = new Map<string, TsxWhere | null>();
  const open = (src: string) => {
    if (!opened.has(src))
      try {
        opened.set(src, whereIn(p, src));
      } catch {
        opened.set(src, null);
      }
    return opened.get(src)!;
  };
  return { file: rel, source, tree, fps: num(root, 'fps', 30), duration: num(root, 'duration', 0), elements, open };
}

/** The project's own files a composition places, each with what places it: part of the film, as a package is not. */
const placedIn = (w: TsxWhere): [TsxPlace, TsxWhere][] =>
  w.elements.flatMap((by) => {
    const inner = by.src && !by.src.startsWith('packages/') && w.open(by.src);
    return inner ? [[by, inner]] : [];
  });

/** An element of a file as what places that file shows it: named from the composition, on the composition's clock. */
function shownBy(w: TsxWhere, by: TsxPlace, inner: TsxWhere, e: TsxPlace): TsxPlace {
  const el = findElement(w.tree, by.path.slice(1).join('/'));
  const said = (key: string, d: number) => {
    const v = 'why' in el || el.el.attrs[key] === undefined ? null : valueOf(el.el.attrs[key]);
    return v?.kind === 'number' ? v.n : d;
  };
  const on = (t: number) => +Math.min(by.end, Math.max(by.start, by.start + (t - said('offset', 0)) / (said('speed', 1) || 1))).toFixed(3);
  return { ...e, ref: `${by.ref}/${e.ref}`, start: on(e.start), end: on(e.end), in: e.in ?? inner };
}

/** The element a note or a quote names (an id, or a path of ids: `card/plate`, into a file one places too) in a TSX
 * composition or a file of the project it places, or undefined when it is gone. */
export function tsxPlaceOf(w: TsxWhere, name: string): TsxPlace | undefined {
  const named = w.elements.find((e) => e.ref === name || e.name === name);
  if (named) return named;
  const f = findElement(w.tree, name);
  if (!('why' in f)) return w.elements.find((e) => e.path.join('/') === f.path.join('/'));
  const ids = name.split('/');
  for (let k = ids.length - 1; k > 0; k--) {
    const by = w.elements.find((e) => e.src && e.ref === ids.slice(0, k).join('/'));
    const inner = by && w.open(by.src!);
    const e = inner && tsxPlaceOf(inner, ids.slice(k).join('/'));
    if (e) return shownBy(w, by, inner, e);
  }
  for (const [by, inner] of placedIn(w)) {
    const e = tsxPlaceOf(inner, name);
    if (e) return shownBy(w, by, inner, e);
  }
  return undefined;
}

/** Every element of a composition in the order written, with those of the project's files it places after what places
 * each. */
export function tsxElements(w: TsxWhere): TsxPlace[] {
  const placed = new Map(placedIn(w));
  return w.elements.flatMap((e) => {
    const inner = placed.get(e);
    return inner ? [e, ...tsxElements(inner).map((x) => shownBy(w, e, inner, x))] : [e];
  });
}

/** Those on screen at t, or at any frame of t..to, as elementsAbout gives a JSON composition's. */
export function tsxLive(w: TsxWhere, t: number, to?: number): TsxPlace[] {
  const f = (x: number) => Math.round(x * w.fps);
  return tsxElements(w).filter((e) => (to === undefined ? e.start <= t && t < e.end : f(e.start) < f(to) && f(e.end) > f(t)));
}
