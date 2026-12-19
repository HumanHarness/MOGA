// nest_elements on a TSX composition (compositions/<name>.tsx), as After Effects' Pre-compose: elements of the
// composition itself moved into a new TSX composition of its size, frame rate and ground, which starts at the first of
// them and lasts until the last ends (their times shifted back by as much), imported and drawn in their place, where
// the first of them was in the drawing order. In a track composition, clips of its tracks (or whole tracks) move into a
// track composition holding the same tracks, and one clip takes their place on the lowest track they were on, as
// Premiere's Nest. Part of the operation registry (DP6).
import fs from 'node:fs';
import path from 'node:path';
import { findElement } from '../../core/tsx-attr.ts';
import { timeEdit, windowOf } from '../../core/tsx-time.ts';
import { printTree, type TsxEl, type TsxTree } from '../../core/tsx-tree.ts';
import { clipOf, fpsOf, freeClipId, idsIn, inOrder, isTrackTree, land, lanes, moveClip, unlocked, type Clip } from '../../core/tsx-tracks.ts';
import type { Context } from '../context.ts';
import { readTsx, writeTsxTree } from '../tsx-nodes.ts';
import { attrSource, ok } from './tsx-elements.ts';
import { coded, refused } from '../../core/error-code.ts';
import { editTree } from '../../core/tsx-edits.ts';

const ID = /^[A-Za-z][\w-]*$/;
const round = (n: number) => +n.toFixed(4);
/** The tag that draws a composition. */
const tagOf = (name: string) => name.replace(/(^|[^A-Za-z0-9])([a-z0-9])/g, (_, _s, c: string) => c.toUpperCase()).replace(/^(?=[^A-Z])/, 'C');
/** What a track is set to that goes with its clips; what shows or locks it stays with the composition it was in. */
const TRACK_STAYS = new Set(['solo', 'off', 'locked']);

/** Clips of a track composition moved into a new one on the same tracks, one clip showing it in their place. */
function nestClips(ctx: Context, rel: string, tree: TsxTree, i: { elements: string[]; name: string; id?: string; out: string }) {
  const dir = ctx.project.dir;
  const root = tree.root[0]!;
  const fps = fpsOf(tree);
  const all = lanes(tree);
  const clips = new Map<string, Clip>();
  for (const name of i.elements) {
    const track = all.find((l) => l.id === name || `${root.id}/${l.id}` === name);
    if (track && !track.clips.length) throw new Error(`track \`${track.id}\` is empty: there is nothing on it to nest`);
    for (const c of track?.clips ?? [clipOf(tree, name).clip]) clips.set(c.id, c);
  }
  const from = Math.min(...[...clips.values()].map((c) => c.from));
  const to = Math.max(...[...clips.values()].map((c) => c.to));
  const held = all.filter((l) => l.clips.some((c) => clips.has(c.id)));
  for (const l of held) unlocked(l, l.clips.find((c) => clips.has(c.id))!.id, 'nesting it');
  let moved = tree;
  for (const c of clips.values()) moved = moveClip(moved, c, -from);
  const kept = (a: string) => (root.attrs[a] !== undefined ? { [a]: root.attrs[a]! } : {});
  const inner: TsxTree = {
    $tsx: 1,
    tops: tree.tops,
    form: 'value',
    root: [
      {
        // a track's own name is free to name the composition: its root then takes another id
        id: freeClipId(tree, i.name),
        tag: 'Composition',
        attrs: {
          ...kept('width'),
          ...kept('height'),
          ...kept('fps'),
          ...kept('theme'),
          timeline: attrSource('tracks'),
          duration: attrSource(round((to - from) / fps)),
        },
        children: moved.root[0]!.children.filter((t) => held.some((l) => l.id === t.id)).map((t) => ({
          ...t,
          attrs: Object.fromEntries(Object.entries(t.attrs).filter(([a]) => !TRACK_STAYS.has(a))),
          children: t.children.filter((c) => clips.has(c.id)),
        })),
      },
    ],
  };
  const src = `./${i.name}.tsx`;
  let outer: TsxTree = {
    ...tree,
    tops: [...tree.tops, { id: `import:${src}`, src: `import ${tagOf(i.name)} from "${src}";` }],
    root: [{ ...root, children: root.children.map((t) => (t.tag === 'Track' ? { ...t, children: t.children.filter((c) => !clips.has(c.id)) } : t)) }],
  };
  if (i.id !== undefined && idsIn(outer).has(i.id)) throw coded('element/taken', { id: i.id }, `"${i.id}" is taken in ${rel}: pass id`);
  const id = i.id ?? freeClipId(outer, i.name);
  const attrs = { start: attrSource(round(from / fps)), duration: attrSource(round((to - from) / fps)) };
  outer = ok(editTree(outer, { edit: 'add', parent: `${root.id}/${held[0]!.id}`, element: { tag: tagOf(i.name), id, attrs } }));
  // up to a free track where what was left behind is in the way
  const landed = land(outer, id, held[0]!.id, 'free');
  fs.writeFileSync(path.join(dir, i.out), printTree(inner));
  writeTsxTree(dir, rel, inOrder(landed.tree));
  return { composition: rel, element: id, nested: i.out, moved: [...clips.keys()], start: round(from / fps), end: round(to / fps) };
}

export function tsxNestElements(ctx: Context, rel: string, i: { elements: string[]; name: string; id?: string }) {
  const dir = ctx.project.dir;
  if (!ID.test(i.name)) throw new Error(`"${i.name}" is not a TSX composition's name: a letter first, then letters, digits, - or _`);
  const out = `compositions/${i.name}.tsx`;
  if (fs.existsSync(path.join(dir, out)) || ctx.project.list('compositions').includes(i.name))
    throw coded('composition/taken', { name: i.name }, `composition "${i.name}" exists already: pass another name`);
  const tree = readTsx(dir, rel).tree;
  const root = tree.root[0]!;
  if (isTrackTree(tree)) return nestClips(ctx, rel, tree, { ...i, out });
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
  const shows: TsxEl = { id, tag, attrs: { start: attrSource(round(from)), duration: attrSource(round(to - from)) }, children: [] };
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
