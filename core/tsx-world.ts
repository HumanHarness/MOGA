// A TSX composition (compositions/<name>.tsx) as feedback finds its elements in it (core/feedback-place.ts World): an
// element by its path of ids after the composition's (`card/plate`; through the clock group that holds a shape alone for
// its time, `dot` for `dot@time/dot`; into an imported composition, `intro/hero`), where it is on the composition's
// clock, what it is, and when one value's keyframes are. Pure: the files come in as trees (docs/decisions/gpu-engine.md,
// 1.0 item 1, step 4 batch 4).
import type { ElementNow } from './feedback-place.ts';
import type { TsxEl, TsxTree } from './tsx-tree.ts';
import { hasTime } from './tsx-time.ts';
import { valueOf } from './tsx-values.ts';

/** The tree of the composition file at a project path, or undefined when it is not there or does not read. */
export type ReadTree = (rel: string) => TsxTree | undefined;

const IMPORT = /^\s*import\s+([\w$]+)\s+from\s+["']([^"']+)["']/;

const num = (el: TsxEl, attr: string): number | undefined => {
  const src = el.attrs[attr];
  if (src === undefined) return undefined;
  const v = valueOf(src);
  return v.kind === 'number' ? v.n : undefined;
};

/** The compositions a file imports, by tag: their project paths. */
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

/** The composition as feedback finds its elements in it, or undefined when its file is not there. */
export function tsxWorld(read: ReadTree, rel: string): { duration: number; near: number; element: (path: string) => ElementNow | undefined } | undefined {
  const tree = read(rel);
  const root = tree?.root.find((e) => e.tag === 'Composition');
  if (!tree || !root) return undefined;
  const duration = num(root, 'duration') ?? 5;
  const fps = num(root, 'fps') ?? 30;
  return {
    duration,
    near: 0.5 / fps,
    element: (path) => {
      let file = rel;
      let at = tree;
      let els = root.children;
      let clock: Clock = { at: 0, rate: 1, from: 0, end: duration };
      let found: ElementNow | undefined;
      const ids = path.split('/');
      for (const [k, id] of ids.entries()) {
        let el = els.find((e) => e.id === id);
        // a shape held alone for its time by a clock group
        const holder = el ? undefined : els.find((e) => e.id === `${id}@time` && e.tag === 'Group');
        if (holder) {
          clock = inside(holder, clock);
          el = holder.children.find((e) => e.id === id);
        }
        if (!el) return undefined;
        const timed = hasTime(el);
        // a shape, a text or a picture shows while its clock does; a video or a sound from its own start
        const start = el.attrs.start !== undefined ? clock.at + (num(el, 'start') ?? 0) / clock.rate : timed ? clock.at : clock.from;
        const d = num(el, 'duration');
        const end = Math.min(clock.end, d !== undefined ? start + d / clock.rate : clock.end);
        const skip = num(el, 'offset') ?? 0;
        const here = el;
        const { rate, at: zero } = clock;
        found = {
          kind: el.tag,
          start: +Math.max(start, clock.from).toFixed(6),
          end: +end.toFixed(6),
          clockStart: +(start - skip / rate).toFixed(6),
          // keyframes count from a timed element's own start, and from its clock's for one with no time of its own
          keys: (value) => keysOf(here, value).map((t) => +((timed ? start : zero) + t / rate - start).toFixed(6)),
        };
        if (k === ids.length - 1) break;
        // into what it holds: a group's children, or the composition it imports
        const nested = importsOf(file, at).get(el.tag);
        clock = inside(el, clock);
        if (nested) {
          const t = read(nested);
          const r = t?.root.find((e) => e.tag === 'Composition');
          if (!t || !r) return undefined;
          file = nested;
          at = t;
          els = r.children;
          clock = { ...clock, end: Math.min(clock.end, clock.at + (num(r, 'duration') ?? Infinity) / clock.rate) };
        } else els = el.children;
      }
      return found;
    },
  };
}

/** The clock of what an element holds: from its start, at its speed, `offset` seconds in. */
function inside(el: TsxEl, c: Clock): Clock {
  const start = c.at + (num(el, 'start') ?? 0) / c.rate;
  const speed = num(el, 'speed') ?? 1;
  const rate = c.rate * (speed || 1);
  const d = num(el, 'duration');
  const end = Math.min(c.end, d !== undefined ? start + d / c.rate : c.end);
  return { at: start - (num(el, 'offset') ?? 0) / rate, rate, from: Math.max(c.from, start), end };
}

/** The times of one value's keyframes, from the element's own start: `attr`, or `node/attr` of a node inside it. */
function keysOf(el: TsxEl, value: string): number[] {
  const cut = value.lastIndexOf('/');
  let at: TsxEl | undefined = el;
  for (const id of cut < 0 ? [] : value.slice(0, cut).split('/')) at = at?.children.find((c) => c.id === id);
  const src = at?.attrs[cut < 0 ? value : value.slice(cut + 1)];
  if (src === undefined) return [];
  const v = valueOf(src);
  return v.kind === 'keys' ? v.stops.map((s) => s.at) : [];
}
