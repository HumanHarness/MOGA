// A TSX composition (compositions/<name>.tsx) as feedback finds its elements in it (core/feedback-place.ts World): an
// element by its path of ids after the composition's (`card/plate`; into an imported composition, `intro/hero`), where it is on the composition's
// clock, what it is, and when one value's keyframes are. Pure: the files come in as trees (docs/decisions/gpu-engine.md,
// 1.0 item 1, step 4 batch 4).
import type { ElementNow } from './feedback-place.ts';
import { fpsOf, lengthOf, timeOf, type TsxEl, type TsxTree } from './tsx-tree.ts';
import { hasTime, isFolder, spanOf } from './tsx-time.ts';
import { valueOf } from './tsx-values.ts';
import { findElement } from './tsx-attr.ts';

/** The tree of the composition file at a project path, or undefined when it is not there or does not read. */
export type ReadTree = (rel: string) => TsxTree | undefined;

const IMPORT = /^\s*import\s+([\w$]+)\s+from\s+["']([^"']+)["']/;

const num = (el: TsxEl, attr: string): number | undefined => {
  const src = el.attrs[attr];
  if (src === undefined) return undefined;
  const v = valueOf(src);
  return v.kind === 'number' ? v.n : undefined;
};

/** The compositions and components a file imports, by tag: their project paths. */
function importsOf(rel: string, tree: TsxTree): Map<string, string> {
  const dir = rel.slice(0, rel.lastIndexOf('/') + 1);
  const out = new Map<string, string>();
  for (const top of tree.tops) {
    const m = IMPORT.exec(top.src);
    if (!m || !m[2]!.endsWith('.tsx')) continue;
    const parts = (dir + m[2]!).split('/');
    const norm: string[] = [];
    for (const p of parts) {
      if (p === '..') norm.pop();
      else if (p !== '.' && p !== '') norm.push(p);
    }
    out.set(m[1]!, norm.join('/'));
  }
  return out;
}

/** A clock: where time 0 of what is inside lands on the home's clock, how fast it runs, and when what is inside shows
 * (from, end). */
type Clock = { at: number; rate: number; from: number; end: number };

/** An element's path of ids from the composition's children, however it is named: a path from them (`card/plate`,
 * `intro/hero`), or as the TSX operations take it (core/tsx-attr.ts findElement), an id found once in the file. The
 * stage and the preview name a clip on a track composition's track by its own id (`title`, where the timeline says
 * `v4/title`: the tracks are unfolded when compiled), so a note on what was picked there finds it. */
function homePath(tree: TsxTree, root: TsxEl, path: string): string[] {
  const ids = path.split('/');
  if (root.children.some((e) => e.id === ids[0])) return ids;
  const at = findElement(tree, path);
  return 'why' in at || at.path[0] !== root.id ? ids : at.path.slice(1);
}

/** The composition as feedback finds its elements in it, or undefined when its file is not there. */
export function tsxWorld(
  read: ReadTree,
  rel: string,
):
  | { duration: number; near: number; element: (path: string) => ElementNow | undefined; node: (layer: string, node: string) => ElementNow | undefined }
  | undefined {
  const tree = read(rel);
  const root = tree?.root.find((e) => e.tag === 'Composition');
  if (!tree || !root) return undefined;
  const duration = lengthOf(root) ?? 5;
  const element = (path: string): ElementNow | undefined => {
    let file = rel;
    // what a file's frames count in: a component's, in the fps of what places it
    let fps = fpsOf(tree);
    let at = tree;
    let els = root.children;
    let clock: Clock = { at: 0, rate: 1, from: 0, end: duration };
    let found: ElementNow | undefined;
    const ids = homePath(tree, root, path);
    for (const [k, id] of ids.entries()) {
      const el = els.find((e) => e.id === id);
      if (!el) return undefined;
      const timed = hasTime(el);
      // every layer shows from its own start (its container's when it writes none)
      const start = timed ? clock.at + (timeOf(el, 'start', fps) ?? 0) / clock.rate : clock.from;
      const d = timeOf(el, 'duration', fps) ?? undefined;
      // a folder spans what it holds
      const folder = isFolder(el) ? spanOf(el.children, clock.at, clock.end, fps, clock.rate) : null;
      const end = folder ? folder[1] : Math.min(clock.end, d !== undefined ? start + d / clock.rate : clock.end);
      const skip = num(el, 'offset') ?? 0;
      const here = el;
      const { rate, at: zero } = clock;
      const counted = fps;
      found = {
        kind: el.tag,
        start: +Math.max(folder ? folder[0] : start, clock.from).toFixed(6),
        end: +end.toFixed(6),
        clockStart: +(start - skip / rate).toFixed(6),
        // keyframes count from its own start
        keys: (value) => keysOf(here, value, counted).map((t) => +((timed ? start : zero) + t / rate - start).toFixed(6)),
      };
      if (k === ids.length - 1) break;
      // into what it holds: a group's children, or the file it draws
      const nested = importsOf(file, at).get(el.tag);
      clock = inside(el, clock, fps);
      if (nested) {
        const t = read(nested);
        // a component's own element is no part of the path, as a composition is not
        const r = t?.root.find((e) => e.tag === 'Composition') ?? t?.root[0];
        if (!t || !r) return undefined;
        file = nested;
        at = t;
        els = r.children;
        if (r.tag === 'Composition') fps = fpsOf(t);
        clock = { ...clock, end: Math.min(clock.end, clock.at + (timeOf(r, 'duration', fps) ?? Infinity) / clock.rate) };
      } else els = el.children;
    }
    return found;
  };
  return {
    duration,
    near: 0.5 / fpsOf(tree),
    element,
    // a node of a layer of this file (a node's id is unique only in its layer): the layer's place and clock, the node's kind
    node: (layer, node) => {
      const path = pathTo(root.children, layer);
      const n = path && childAt(root.children, path)?.children.find((c) => c.id === node);
      const at = n && path ? element(path.join('/')) : undefined;
      return at && n ? { ...at, kind: n.tag, keys: (value) => at.keys(`${node}/${value}`) } : undefined;
    },
  };
}

/** The ids from the file's top down to the element `id`, or undefined when it is not in the file. */
function pathTo(els: TsxEl[], id: string): string[] | undefined {
  for (const e of els) {
    if (e.id === id) return [id];
    const inner = e.id ? pathTo(e.children, id) : undefined;
    if (inner) return [e.id, ...inner];
  }
  return undefined;
}
function childAt(els: TsxEl[], path: string[]): TsxEl | undefined {
  let at: TsxEl | undefined;
  for (const id of path) {
    at = (at ? at.children : els).find((c) => c.id === id);
    if (!at) return undefined;
  }
  return at;
}

/** The clock of what an element holds: from its start, at its speed, `offset` seconds in. */
function inside(el: TsxEl, c: Clock, fps: number): Clock {
  const start = c.at + (timeOf(el, 'start', fps) ?? 0) / c.rate;
  const speed = num(el, 'speed') ?? 1;
  const rate = c.rate * (speed || 1);
  const d = timeOf(el, 'duration', fps) ?? undefined;
  const end = Math.min(c.end, d !== undefined ? start + d / c.rate : c.end);
  return { at: start - (num(el, 'offset') ?? 0) / rate, rate, from: Math.max(c.from, start), end };
}

/** The times of one value's keyframes in seconds (their frames count in `fps`), from the element's own start: `attr`, or `node/attr` of a node inside it. */
function keysOf(el: TsxEl, value: string, fps: number): number[] {
  const cut = value.lastIndexOf('/');
  let at: TsxEl | undefined = el;
  for (const id of cut < 0 ? [] : value.slice(0, cut).split('/')) at = at?.children.find((c) => c.id === id);
  const src = at?.attrs[cut < 0 ? value : value.slice(cut + 1)];
  if (src === undefined) return [];
  const v = valueOf(src, fps);
  return v.kind === 'keys' ? v.stops.map((s) => s.at) : [];
}
