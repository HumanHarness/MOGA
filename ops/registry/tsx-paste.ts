// Copying on the timeline of a TSX composition (compositions/<name>.tsx): paste_elements (⌘D, ⌘C ⌘V: copies with ids of
// their own, keeping their times to each other, from this composition or another TSX one), paste_keyframes (stops
// copied, the earliest at the playhead, onto the elements they came from or others) and slip_elements (a video or a
// sound shown from further in or earlier, its place on the timeline kept). Part of the operation registry (DP6).
import { protectDriven } from '../../core/tsx-mapping.ts';
import { findElement } from '../../core/tsx-attr.ts';
import { clocked, isClock, windowOf } from '../../core/tsx-time.ts';
import { freeId, type TsxEl, type TsxTree } from '../../core/tsx-tree.ts';
import type { TimedElement } from '../../core/timeline-edit-rpc.ts';
import { valueOf, type Stop } from '../../core/tsx-values.ts';
import { editTree } from '../../core/tsx-edits.ts';
import type { Context } from '../context.ts';
import { readTsx, writeTsxTree } from '../tsx-nodes.ts';
import { attrSource, ok } from './tsx-elements.ts';
import { tsxOf } from './tsx-read.ts';
import { fpsOf, nodeAttr } from './tsx-timeline.ts';
import { refused } from '../../core/error-code.ts';

const round = (n: number) => +n.toFixed(4);
const FROM_TSX = 'a TSX composition takes elements copied from another TSX composition';

/** The top-level element a name stands for on the timeline: the element, or the clock group holding it. */
function topOf(tree: TsxTree, name: string): { el: TsxEl; path: string[]; leaf: TsxEl } {
  const f = findElement(tree, name);
  if ('why' in f) throw refused(f);
  if (f.path.length === 2) return { el: f.el, path: f.path, leaf: isClock(f.el) ? f.el.children[0]! : f.el };
  const up = findElement(tree, f.path.slice(0, -1).join('/'));
  if (f.path.length === 3 && !('why' in up) && isClock(up.el)) return { el: up.el, path: up.path, leaf: f.el };
  throw new Error(`"${name}" is inside ${f.path.slice(1, -1).join('/')}: copy the composition's own elements`);
}

export function tsxPasteElements(
  ctx: Context,
  rel: string,
  i: { elements: string[]; from?: string; at?: number; track?: string; overwrite?: boolean; free?: boolean },
) {
  if (i.track !== undefined || i.overwrite || i.free) throw new Error('track, overwrite and free are for track compositions');
  const dir = ctx.project.dir;
  const fromRel = i.from === undefined ? rel : tsxOf(ctx, { composition: i.from });
  if (!fromRel) throw new Error(FROM_TSX);
  const source = readTsx(dir, fromRel).tree;
  let tree = fromRel === rel ? source : readTsx(dir, rel).tree;
  const picked = i.elements.map((n) => {
    const t = topOf(source, n);
    const w = windowOf(source, t.path);
    if ('why' in w) throw refused(w);
    return { ...t, w };
  });
  const first = Math.min(...picked.map((p) => p.w.start));
  const last = Math.max(...picked.map((p) => p.w.end));
  const at = i.at ?? last;
  const root = tree.root[0]!;
  const fps = fpsOf(tree);
  // what the copies draw that the file imports
  if (fromRel !== rel) for (const top of source.tops) if (!tree.tops.some((t) => t.id === top.id)) tree = { ...tree, tops: [...tree.tops, top] };
  const answer: TimedElement[] = [];
  for (const p of picked) {
    const names = new Set(tree.root[0]!.children.flatMap((c) => [c.id, c.id.replace(/@time(-\d+)?$/, '')]));
    const id = freeId(p.leaf.id, names);
    const copy: TsxEl = structuredClone(p.el === p.leaf ? { ...p.el, id } : { ...p.el, id: `${id}@time`, children: [{ ...p.leaf, id }] });
    tree = { ...tree, root: [{ ...tree.root[0]!, children: [...tree.root[0]!.children, copy] }] };
    // its time: its own, or that of the group holding it for that
    const c = clocked(tree, [`${root.id}/${copy.id}`]);
    if ('why' in c) throw refused(c);
    tree = c.tree;
    const start = Math.round((at + p.w.start - first) * fps) / fps;
    tree = ok(editTree(tree, { edit: 'attr', element: c.names[0]!, attr: 'start', value: attrSource(round(start)) }));
    if (p.w.end - p.w.start !== Infinity)
      tree = ok(editTree(tree, { edit: 'attr', element: c.names[0]!, attr: 'duration', value: attrSource(round(p.w.end - p.w.start)) }));
    answer.push({ element: id, start: round(start), end: round(start + p.w.end - p.w.start) });
  }
  writeTsxTree(dir, rel, tree);
  return { elements: answer };
}

type CopiedKey = { element: string; value: string; t: number; v: unknown; ease?: unknown };

export function tsxPasteKeyframes(ctx: Context, rel: string, i: { keys: CopiedKey[]; at: number; elements?: string[] }) {
  let tree = readTsx(ctx.project.dir, rel).tree;
  const first = Math.min(...i.keys.map((k) => k.t));
  const onto = (k: CopiedKey) => i.elements ?? [k.element];
  // per element and value, the stops pasted, on the element's own clock
  const lists = new Map<string, { element: string; attr: string; stops: Stop[] }>();
  for (const k of i.keys)
    for (const name of onto(k)) {
      const n = nodeAttr(tree, name, k.value);
      const w = windowOf(tree, n.element.split('/'));
      if ('why' in w) throw refused(w);
      if (typeof k.v !== 'number' && typeof k.v !== 'string') throw new Error('a keyframe holds a number, a colour or a text');
      const at = round(i.at + k.t - first - w.start);
      const ease = typeof k.ease === 'string' || Array.isArray(k.ease) ? { ease: k.ease as string | number[] } : {};
      const key = `${n.element}\n${n.attr}`;
      const l = lists.get(key) ?? { element: n.element, attr: n.attr, stops: [] };
      l.stops.push({ at, value: k.v, ...ease });
      lists.set(key, l);
    }
  for (const l of lists.values()) {
    const f = findElement(tree, l.element);
    if ('why' in f) throw refused(f);
    const src = f.el.attrs[l.attr];
    protectDriven(src, l.attr);
    const now = src === undefined ? null : valueOf(src);
    const kept = now?.kind === 'keys' ? now.stops.filter((s) => !l.stops.some((p) => Math.abs(p.at - s.at) < 1e-4)) : [];
    const stops = [...kept, ...l.stops].sort((a, b) => a.at - b.at);
    tree = ok(editTree(tree, { edit: 'attr', element: l.element, attr: l.attr, value: attrSource(stops) }));
  }
  writeTsxTree(ctx.project.dir, rel, tree);
  return { keys: i.keys.length * (i.elements?.length ?? 1) };
}

export function tsxSlipElements(ctx: Context, rel: string, i: { elements: string[]; by: number }) {
  let tree = readTsx(ctx.project.dir, rel).tree;
  const by = i.by / fpsOf(tree);
  const out: { element: string; in: number }[] = [];
  for (const name of i.elements) {
    const f = findElement(tree, name);
    if ('why' in f) throw refused(f);
    if (f.el.tag !== 'Video' && f.el.tag !== 'Audio') throw new Error(`"${name}" plays no source: only a <Video> or an <Audio> slips`);
    const v = f.el.attrs.offset === undefined ? null : valueOf(f.el.attrs.offset);
    const now = v === null ? 0 : v.kind === 'number' ? v.n : null;
    if (now === null) throw new Error(`"${name}"'s offset is not a number: change it in the file`);
    const next = round(now + by);
    if (next < 0) throw new Error(`"${name}" would show from before its source starts`);
    tree = ok(editTree(tree, { edit: 'attr', element: f.path.join('/'), attr: 'offset', value: attrSource(next) }));
    out.push({ element: f.el.id, in: next });
  }
  writeTsxTree(ctx.project.dir, rel, tree);
  return { elements: out };
}
