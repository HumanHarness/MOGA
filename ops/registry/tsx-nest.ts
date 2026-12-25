// nest_elements on a TSX composition (compositions/<name>.tsx), as After Effects' Pre-compose: elements of the
// composition itself moved into a new TSX composition of its size, frame rate and ground, which starts at the first of
// them and lasts until the last ends (their times shifted back by as much), imported and drawn in their place, where
// the first of them was in the drawing order. Part of the operation registry (DP6).
import fs from 'node:fs';
import path from 'node:path';
import { findElement } from '../../core/tsx-attr.ts';
import { timeEdit, windowOf } from '../../core/tsx-time.ts';
import { valueOf } from '../../core/tsx-values.ts';
import { printTree, type TsxEl, type TsxTree } from '../../core/tsx-tree.ts';
import type { Context } from '../context.ts';
import { readTsx, writeTsxTree } from '../tsx-nodes.ts';
import {
  addTrack,
  clipOf,
  fpsOf,
  freeClipId,
  freeOver,
  idsIn,
  inOrder,
  isTrackTree,
  lanes,
  moveClip,
  overlapIn,
  trackId,
  unlocked,
} from '../../core/tsx-tracks.ts';
import { editTree } from '../../core/tsx-edits.ts';
import { attrSource, byItsMiddle, ok } from './tsx-elements.ts';
import { coded, refused } from '../../core/error-code.ts';

const ID = /^[A-Za-z][\w-]*$/;
const round = (n: number) => +n.toFixed(4);

export function tsxNestElements(ctx: Context, rel: string, i: { elements: string[]; name: string; id?: string }) {
  const dir = ctx.project.dir;
  if (!ID.test(i.name)) throw new Error(`"${i.name}" is not a TSX composition's name: a letter first, then letters, digits, - or _`);
  const out = `compositions/${i.name}.tsx`;
  if (fs.existsSync(path.join(dir, out)) || ctx.project.list('compositions').includes(i.name))
    throw coded('composition/taken', { name: i.name }, `composition "${i.name}" exists already: pass another name`);
  const tree = readTsx(dir, rel).tree;
  if (isTrackTree(tree)) return nestClips(ctx, rel, tree, i);
  const root = tree.root[0]!;
  const picked = i.elements.map((n) => {
    const f = findElement(tree, n);
    if ('why' in f) throw refused(f);
    if (f.path.length !== 2) throw new Error(`"${n}" is inside ${f.path.slice(1, -1).join('/')}: only the composition's own elements can be nested`);
    const w = windowOf(tree, f.path);
    if ('why' in w) throw refused(w);
    return { el: f.el, w, k: root.children.indexOf(f.el) };
  });
  const ids = new Set(picked.map((p) => p.el.id));
  const from = Math.min(...picked.map((p) => p.w.start));
  const to = Math.max(...picked.map((p) => p.w.end));
  const kept = (a: string) => (root.attrs[a] !== undefined ? { [a]: root.attrs[a]! } : {});
  // the new composition: what they drew, from the first start
  let inner: TsxTree = {
    $tsx: 1,
    tops: tree.tops,
    form: 'value',
    root: [
      {
        id: i.name,
        tag: 'Composition',
        attrs: { ...kept('width'), ...kept('height'), ...kept('fps'), ...kept('theme'), duration: attrSource(round(to - from)) },
        children: root.children.filter((c) => ids.has(c.id)),
      },
    ],
  };
  if (from > 0) inner = ok(timeEdit(inner, { edit: 'move', elements: [...ids].map((id) => `${i.name}/${id}`), by: -from }));
  // in their place, an element drawing it
  const tag = tagOf(i.name);
  const id = i.id ?? i.name;
  if (root.children.some((c) => !ids.has(c.id) && c.id === id)) throw coded('element/taken', { id }, `"${id}" is taken in ${rel}: pass id`);
  const centre = placedBy(root);
  const shows: TsxEl = { id, tag, attrs: { start: attrSource(round(from)), duration: attrSource(round(to - from)), ...centre }, children: [] };
  const first = Math.min(...picked.map((p) => p.k));
  const children = root.children.flatMap((c, k) => (k === first ? [shows] : ids.has(c.id) ? [] : [c]));
  const src = `./${i.name}.tsx`;
  const outer: TsxTree = {
    ...tree,
    tops: [...tree.tops, { id: `import:${src}`, src: `import ${tag} from "${src}";` }],
    root: [{ ...root, children }],
  };
  fs.writeFileSync(path.join(dir, out), printTree(inner));
  writeTsxTree(dir, rel, outer);
  return { composition: rel, element: id, nested: out, moved: [...ids], start: round(from), end: round(to) };
}

/** Where the element drawing the nested composition, which has the size of this one, is placed. */
function placedBy(root: TsxEl): TsxEl['attrs'] {
  const side = (a: string) => {
    const v = valueOf(root.attrs[a] ?? '');
    return v.kind === 'number' ? v.n : undefined;
  };
  return Object.fromEntries(Object.entries(byItsMiddle({ width: side('width'), height: side('height') })).map(([k, v]) => [k, attrSource(v)]));
}

/** The tag a composition is imported under: its name in PascalCase. */
const tagOf = (name: string) => name.replace(/(^|[^A-Za-z0-9])([a-z0-9])/g, (_, _s, c: string) => c.toUpperCase()).replace(/^(?=[^A-Z])/, 'C');

/** The track switches and fader a nested track keeps, so its clips are drawn and heard there as they were (`solo` is about the
 * whole composition's tracks and `locked` refuses the nest, so neither goes with them). */
const KEPT_SWITCHES = ['off', 'muted', 'label', 'volume'];

/** nest_elements on a track composition, as Resolve's compound clip and Premiere's nest (issue 2210): the picked clips
 * moved into a new track composition of the same size and frame rate, each on a track of its own track's id, the tracks
 * in the order they had (the lowest picked track is its track 1), times shifted to start at 0 with their keyframes. One
 * clip of it takes their place over the stretch from the first start to the last end, on the highest picked track when
 * that is free there, else on a new track right above it: whatever was drawn over the picked clips still is. */
function nestClips(ctx: Context, rel: string, tree: TsxTree, i: { elements: string[]; name: string; id?: string }) {
  const dir = ctx.project.dir;
  const root = tree.root[0]!;
  const fps = fpsOf(tree);
  // a clip is named by its id, <track>/<clip>, or with the composition's id first; a track stands for all its clips
  const named = (n: string) => (n.startsWith(`${root.id}/`) ? n.slice(root.id.length + 1) : n);
  const asked = i.elements.map(named).flatMap((n) => {
    const track = lanes(tree).find((l) => l.id === n);
    if (track && !track.clips.length) throw new Error(`track \`${n}\` is empty: there is nothing on it to nest`);
    return track ? track.clips.map((c) => c.id) : [n];
  });
  const picked = [
    ...new Map(
      asked.map((n) => {
        const { clip, lane } = clipOf(tree, n);
        unlocked(lane, clip, 'nesting it');
        return [clip.id, { clip, lane }] as const;
      }),
    ).values(),
  ];
  const ids = new Set(picked.map((p) => p.clip.id));
  const from = Math.min(...picked.map((p) => p.clip.from));
  const to = Math.max(...picked.map((p) => p.clip.to));
  if (!(to > from)) throw new Error('the clips picked last no frame: there is nothing to nest');
  const taken = (x: string) => !ids.has(x) && idsIn(tree).has(x);
  // a composition named as a track is (its captions nested whole) is shown by a clip with a free id
  const id = i.id ?? (taken(i.name) ? freeClipId(tree, i.name) : i.name);
  if (!ID.test(id)) throw new Error(`"${id}" is not an id: a letter first, then letters, digits, - or _`);
  if (taken(id)) throw coded('element/taken', { id }, `"${id}" is taken in ${rel}: pass id`);
  const seconds = round((to - from) / fps);
  // the new composition: the picked tracks, bottom first, each holding its picked clips
  const used = new Set(picked.map((p) => p.lane.id));
  const tracks = root.children.filter((t) => t.tag === 'Track' && used.has(t.id));
  const kept = (a: string) => (root.attrs[a] !== undefined ? { [a]: root.attrs[a]! } : {});
  let inner: TsxTree = {
    $tsx: 1,
    tops: tree.tops,
    form: 'value',
    root: [
      {
        // not a track's id, which the compiler would take for the composition's own
        id: freeClipId(tree, i.name),
        tag: 'Composition',
        attrs: { timeline: '"tracks"', ...kept('width'), ...kept('height'), ...kept('fps'), ...kept('theme'), duration: attrSource(seconds) },
        children: tracks.map((t) => ({
          id: t.id,
          tag: 'Track',
          attrs: Object.fromEntries(KEPT_SWITCHES.filter((k) => t.attrs[k] !== undefined).map((k) => [k, t.attrs[k]!])),
          children: t.children.filter((c) => ids.has(c.id)),
        })),
      },
    ],
  };
  for (const p of picked) inner = moveClip(inner, p.clip, -from);
  // in their place: the picked clips taken off their tracks, and one clip of the new composition
  let outer: TsxTree = {
    ...tree,
    root: [
      { ...root, children: root.children.map((t) => (t.tag === 'Track' && used.has(t.id) ? { ...t, children: t.children.filter((c) => !ids.has(c.id)) } : t)) },
    ],
  };
  const top = picked.map((p) => p.lane).reduce((a, b) => (b.number > a.number ? b : a));
  let onto = top.id;
  let added: string | undefined;
  if (
    !freeOver(
      lanes(outer).find((l) => l.id === top.id)!,
      from,
      to,
    )
  ) {
    added = onto = trackId(outer, 'v');
    outer = addTrack(outer, top.number, onto);
  }
  const tag = tagOf(i.name);
  const src = `./${i.name}.tsx`;
  outer = { ...outer, tops: [...outer.tops, { id: `import:${src}`, src: `import ${tag} from "${src}";` }] };
  const start = round(from / fps);
  const centre = placedBy(root);
  const w = editTree(outer, {
    edit: 'add',
    parent: `${root.id}/${onto}`,
    element: { tag, id, attrs: { start: attrSource(start), duration: attrSource(seconds), ...centre } },
  });
  outer = inOrder(ok(w));
  const overlap = overlapIn(outer);
  if (overlap) throw new Error(overlap);
  fs.writeFileSync(path.join(dir, `compositions/${i.name}.tsx`), printTree(inner));
  writeTsxTree(dir, rel, outer);
  return {
    composition: rel,
    element: id,
    nested: `compositions/${i.name}.tsx`,
    moved: [...ids],
    start,
    end: round(to / fps),
    track: onto,
    ...(added ? { tracks: [added] } : {}),
  };
}
