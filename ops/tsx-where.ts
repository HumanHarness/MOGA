// Where feedback points in a composition written in TSX (compositions/<name>.tsx), read from its file with no compiler:
// each element by the name edit_tsx and set_tsx_attr take (its id, or its path of ids where ids repeat), its tag, the
// lines that write it and its stretch on the film's clock (core/tsx-time.ts windowOf). ops/where.ts gives it to list_notes,
// inbox and trail as it gives a JSON composition's, and the agent's prompt (agent/tsx-pointed.ts) cites the lines the way
// a code tool cites a selection (issue #1749).
import { isClock, windowOf } from '../core/tsx-time.ts';
import { findElement } from '../core/tsx-attr.ts';
import type { TsxEl, TsxLines, TsxTree } from '../core/tsx-tree.ts';
import { valueOf } from '../core/tsx-values.ts';
import fs from 'node:fs';
import path from 'node:path';
import type { Project } from './project.ts';

/** The engine's reader of the format. It lives with live sync (ops/tsx-parse.ts), which this layer does not depend
 * on, so that module hands it here when it loads, as it hands it to core/sync-patch.ts. */
let reader: { tree: (text: string) => TsxTree; lines: (text: string) => TsxLines[] } | null = null;
export function useTsxReader(r: typeof reader) {
  reader = r;
}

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
};

/** A TSX composition read for where: its file, source, fps and every drawn element in the order written. */
export type TsxWhere = { file: string; source: string; tree: TsxTree; fps: number; duration: number; elements: TsxPlace[] };

/** The composition as a TsxWhere, or null when the project holds none of that name in TSX. Throws when it does not parse. */
export function tsxWhere(p: Project, composition: string): TsxWhere | null {
  // a composition is written in TSX when the project lists no JSON one of that name and the file is there (ops/tsx-list.ts)
  const file = path.join(p.dir, 'compositions', `${composition}.tsx`);
  if (p.list('compositions').includes(composition) || !fs.existsSync(file)) return null;
  if (!reader) throw new Error('the TSX reader is not loaded (ops/tsx-parse.ts)');
  const source = fs.readFileSync(file, 'utf8');
  const tree = reader.tree(source);
  const root = tree.root[0];
  if (!root) throw new Error(`compositions/${composition}.tsx holds no composition`);
  const lines = new Map(reader.lines(source).map((l) => [l.path.join('/'), l]));
  // what a tag places when it is imported (`import Intro from './intro.tsx'`): that file, from the project
  const imported = new Map<string, string>();
  for (const top of tree.tops) {
    const m = /^\s*import\s+([\w$]+)\s+from\s+["']\.\.?\/([^"']+)["']/.exec(top.src);
    if (m) imported.set(m[1]!, top.src.includes("'../") || top.src.includes('"../') ? m[2]! : `compositions/${m[2]}`);
  }
  const num = (el: TsxEl, k: string, d: number) => {
    const v = el.attrs[k] === undefined ? null : valueOf(el.attrs[k]);
    return v?.kind === 'number' ? v.n : d;
  };
  const all: { el: TsxEl; path: string[]; ref: string[] }[] = [];
  const walk = (els: TsxEl[], up: string[], named: string[]) => {
    for (const c of els) {
      if (UNDRAWN.has(c.tag)) continue;
      // a clock group (core/tsx-time.ts) is its element's time: the element is what is named and cited
      const el = isClock(c) ? c.children[0]! : c;
      const path = isClock(c) ? [...up, c.id, el.id] : [...up, el.id];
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
    const w = windowOf(tree, path);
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
  return { file: `compositions/${composition}.tsx`, source, tree, fps: num(root, 'fps', 30), duration: num(root, 'duration', 0), elements };
}

/** The element a note or a quote names (an id, or a path of ids) in a TSX composition, or undefined when it is gone. */
export function tsxPlaceOf(w: TsxWhere, name: string): TsxPlace | undefined {
  const named = w.elements.find((e) => e.ref === name || e.name === name);
  if (named) return named;
  const f = findElement(w.tree, name);
  return 'why' in f ? undefined : w.elements.find((e) => e.path.join('/') === f.path.join('/'));
}

/** The elements on screen at t, or at any frame of t..to, as elementsAbout gives a JSON composition's. */
export function tsxLive(w: TsxWhere, t: number, to?: number): TsxPlace[] {
  const f = (x: number) => Math.round(x * w.fps);
  return w.elements.filter((e) => (to === undefined ? e.start <= t && t < e.end : f(e.start) < f(to) && f(e.end) > f(t)));
}
