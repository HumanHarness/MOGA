// Copying on the timeline of a TSX composition (compositions/<name>.tsx): paste_elements (⌘D, ⌘C ⌘V: copies with ids of
// their own, keeping their times to each other, from this composition or another TSX one), paste_keyframes (stops
// copied, the earliest at the playhead, onto the elements they came from or others) and slip_elements (a video or a
// sound shown from further in or earlier, its place on the timeline kept). Into a track composition each copy goes on a
// track, and lands as core/tsx-tracks.ts says: refused over another, or up to a free track (free), over what lies there
// (overwrite) or pushing it on (insert). Part of the operation registry (DP6).
import { planSlip } from '../../core/tsx-clip-edit.ts';
import { protectDriven } from '../../core/tsx-mapping.ts';
import { findElement, swapAt } from '../../core/tsx-attr.ts';
import { isFolder, numberOf, windowOf } from '../../core/tsx-time.ts';
import { freeId, type TsxEl, type TsxTree } from '../../core/tsx-tree.ts';
import type { TimedElement } from '../../core/timeline-edit-rpc.ts';
import { valueOf, type Stop } from '../../core/tsx-values.ts';
import { editTree } from '../../core/tsx-edits.ts';
import type { Context } from '../context.ts';
import * as history from '../history.ts';
import { readTsx, writeTsxTree } from '../tsx-nodes.ts';
import { parseTsx } from '../tsx-parse.ts';
import { attrSource, ok } from './tsx-elements.ts';
import { tsxOf } from './tsx-read.ts';
import { fpsOf, nodeAttr } from './tsx-timeline.ts';
import { resolveVersion } from './timeline-paste.ts';
import { refused } from '../../core/error-code.ts';
import { freeClipId, inOrder, isTrackTree, land, lanes, laneOf, overlapIn, unlocked } from '../../core/tsx-tracks.ts';

const round = (n: number) => +n.toFixed(4);
const FROM_TSX = 'a TSX composition takes elements copied from another TSX composition';

/** The top-level element a name stands for on the timeline: a direct child of the composition, a clip on a track, or
 * a layer inside layer-group folders (<Group> with no start/duration). */
function topOf(tree: TsxTree, name: string): { el: TsxEl; path: string[]; track?: string } {
  const f = findElement(tree, name);
  if ('why' in f) throw refused(f);
  if (f.path.length === 2) return { el: f.el, path: f.path };
  if (f.path.length === 3 && f.parent === 'Track') return { el: f.el, path: f.path, track: f.path[1] };
  if (f.path.length > 2) {
    let allFolders = true;
    for (let d = 2; d < f.path.length; d++) {
      const anc = findElement(tree, f.path.slice(0, d).join('/'));
      if ('why' in anc || anc.el.tag !== 'Group' || !isFolder(anc.el)) {
        allFolders = false;
        break;
      }
    }
    if (allFolders) return { el: f.el, path: f.path };
  }
  throw new Error(`"${name}" is inside ${f.path.slice(1, -1).join('/')}: copy the composition's own elements`);
}

/** Layer and folder ids in a composition (recursing into layer-group folders, not into a layer's internal nodes). */
function layerIds(tree: TsxTree): Set<string> {
  const out = new Set<string>();
  const walk = (els: TsxEl[]) => {
    for (const el of els) {
      out.add(el.id);
      if (el.tag === 'Group' && isFolder(el)) walk(el.children);
    }
  };
  walk(tree.root[0]?.children ?? []);
  return out;
}

/** Shifts every member of a copied layer-group folder by `delta` seconds and renews ids that collide with `taken`. */
function shiftFolderCopy(el: TsxEl, delta: number, fps: number, taken: Set<string>): TsxEl {
  const id = freeId(el.id, taken);
  taken.add(id);
  if (el.tag === 'Group' && isFolder(el)) {
    return { ...el, id, children: el.children.map((c) => shiftFolderCopy(c, delta, fps, taken)) };
  }
  const s = numberOf(el, 'start') ?? 0;
  const nextStart = Math.round((s + delta) * fps) / fps;
  return { ...el, id, attrs: { ...el.attrs, start: attrSource(round(nextStart)) } };
}

export function tsxPasteElements(
  ctx: Context,
  rel: string,
  i: { elements: string[]; from?: string; from_version?: string; at?: number; track?: string; overwrite?: boolean; free?: boolean; insert?: boolean },
) {
  const dir = ctx.project.dir;
  const fromRel = i.from === undefined ? rel : tsxOf(ctx, { composition: i.from });
  if (!fromRel) throw new Error(FROM_TSX);
  const source = i.from_version ? parseTsx(history.show(ctx.project, resolveVersion(ctx, i.from_version), fromRel) as string) : readTsx(dir, fromRel).tree;
  let tree = !i.from_version && fromRel === rel ? source : readTsx(dir, rel).tree;
  const tracks = isTrackTree(tree);
  if (!tracks && (i.track !== undefined || i.overwrite || i.free || i.insert))
    throw new Error('track, overwrite, insert and free are for track compositions: in a layer composition elements may overlap');
  if ([i.overwrite, i.free, i.insert].filter(Boolean).length > 1) throw new Error('overwrite, insert or free, one of them');
  const seen = new Set<string>();
  const picked = i.elements.flatMap((n) => {
    const t = topOf(source, n);
    const key = t.path.join('/');
    if (seen.has(key)) return [];
    seen.add(key);
    const w = windowOf(source, t.path);
    if ('why' in w) throw refused(w);
    return [{ ...t, w }];
  });
  if (i.insert && picked.length !== 1) throw new Error('insert pastes one element at a time');
  const first = Math.min(...picked.map((p) => p.w.start));
  const last = Math.max(...picked.map((p) => p.w.end));
  const at = i.at ?? last;
  const root = tree.root[0]!;
  const fps = fpsOf(tree);
  // each copy's track: the one given, else the one it was on, where this composition has it
  const ls = tracks ? lanes(tree) : [];
  const trackFor = (p: (typeof picked)[number]) => {
    const id = i.track ?? p.track;
    if (id === undefined || !ls.some((l) => l.id === id))
      throw new Error(`\`${p.el.id}\` has no track in this composition: give track (tracks: ${ls.map((l) => l.id).join(', ')})`);
    unlocked(laneOf(ls, id));
    return id;
  };
  const onto = tracks ? picked.map(trackFor) : [];
  // what the copies draw that the file imports
  if (fromRel !== rel || i.from_version)
    for (const top of source.tops) if (!tree.tops.some((t) => t.id === top.id)) tree = { ...tree, tops: [...tree.tops, top] };
  const how = i.overwrite ? 'overwrite' : i.insert ? 'insert' : i.free ? 'free' : null;
  const answer: TimedElement[] = [];
  const removed: string[] = [];
  const changed: string[] = [];
  for (const [k, p] of picked.entries()) {
    const parent = tracks ? `${root.id}/${onto[k]}` : root.id;
    const start = Math.round((at + p.w.start - first) * fps) / fps;
    if (!tracks && p.el.tag === 'Group' && isFolder(p.el)) {
      const taken = layerIds(tree);
      const copy = shiftFolderCopy(structuredClone(p.el), start - p.w.start, fps, taken);
      tree = { ...tree, root: swapAt(tree.root, parent.split('/'), (e) => ({ ...e, children: [...e.children, copy] })) };
      answer.push({ element: copy.id, start: round(start), end: round(start + p.w.end - p.w.start) });
      continue;
    }
    const id = tracks ? freeClipId(tree, p.el.id) : freeId(p.el.id, layerIds(tree));
    const copy: TsxEl = structuredClone({ ...p.el, id });
    tree = { ...tree, root: swapAt(tree.root, parent.split('/'), (e) => ({ ...e, children: [...e.children, copy] })) };
    const here = `${parent}/${copy.id}`;
    tree = ok(editTree(tree, { edit: 'attr', element: here, attr: 'start', value: attrSource(round(start)) }));
    if (p.w.end - p.w.start !== Infinity)
      tree = ok(editTree(tree, { edit: 'attr', element: here, attr: 'duration', value: attrSource(round(p.w.end - p.w.start)) }));
    if (tracks && how) {
      const l = land(tree, id, onto[k]!, how);
      tree = l.tree;
      removed.push(...l.removed);
      changed.push(...l.changed);
    }
    answer.push({ element: id, start: round(start), end: round(start + p.w.end - p.w.start) });
  }
  if (tracks) {
    tree = inOrder(tree);
    const overlap = overlapIn(tree);
    if (overlap) throw new Error(`${overlap}: paste with free to go up to a free track, or overwrite or insert`);
  }
  writeTsxTree(dir, rel, tree);
  const copies = new Set(answer.map((a) => a.element));
  const moved = [...new Set(changed)].filter((id) => !copies.has(id) && !removed.includes(id));
  return {
    elements: answer,
    ...(removed.length ? { removed } : {}),
    ...(moved.length
      ? {
          moved: moved.map((element) => {
            const c = lanes(tree)
              .flatMap((l) => l.clips)
              .find((x) => x.id === element)!;
            return { element, start: round(c.from / fps), end: round(c.to / fps) };
          }),
        }
      : {}),
  };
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
  const plan = planSlip(readTsx(ctx.project.dir, rel).tree, i);
  writeTsxTree(ctx.project.dir, rel, plan.tree);
  return { elements: plan.elements };
}
