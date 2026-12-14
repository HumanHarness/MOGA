// add_sound and add_adjustment on a TSX composition (compositions/<name>.tsx). A sound is an <Audio> on top of the
// composition, held for its time by a clock group (`<id>@time`, core/tsx-time.ts), from `at` for `dur` seconds or to
// the composition's end, `in` seconds into its file. An adjustment is a <Grade> with no children: it grades what is
// drawn before it in the element it is in. One change, one undo each. Part of the operation registry (DP6).
import fs from 'node:fs';
import path from 'node:path';
import { editTree } from '../../core/tsx-edits.ts';
import { clocked } from '../../core/tsx-time.ts';
import { freeId, type TsxTree } from '../../core/tsx-tree.ts';
import { valueOf } from '../../core/tsx-values.ts';
import type { Context } from '../context.ts';
import { MEDIA_REF, pathOf } from '../media-ids.ts';
import { readTsx, writeTsxTree } from '../tsx-nodes.ts';
import { attrSource, ok } from './tsx-elements.ts';
import { keepLut } from './grade.ts';
import { findElement } from '../../core/tsx-attr.ts';

type Sound = { src: string; at?: number; in?: number; dur?: number; volume?: number; fadeIn?: number; fadeOut?: number; id?: string };

export function tsxAddSound(ctx: Context, rel: string, i: Sound & { composition: string }) {
  const ref = MEDIA_REF.exec(i.src);
  const file = ref ? pathOf(ctx.project.dir, ref[1]!) : i.src.replace(/^\//, '');
  if (file === undefined) throw new Error(`${i.src} is not a file of this project (search kind media lists them)`);
  if (!path.isAbsolute(file) && !fs.existsSync(path.join(ctx.project.dir, file))) throw new Error(`no file at ${file}: import it with import_file first`);
  let tree: TsxTree = readTsx(ctx.project.dir, rel).tree;
  const root = tree.root[0]!;
  const length = ((v) => (v.kind === 'number' ? v.n : 5))(valueOf(root.attrs.duration ?? '{5}'));
  const at = i.at ?? 0;
  const dur = i.dur ?? length - at;
  if (dur <= 0) throw new Error(`at ${at} s is past the end of ${i.composition} (${length} s): give dur`);
  const taken = new Set(root.children.flatMap((c) => [c.id, c.id.replace(/@time(-\d+)?$/, '')]));
  if (i.id && taken.has(i.id)) throw new Error(`there is already an element "${i.id}"`);
  const base =
    i.id ||
    file
      .split('/')
      .pop()!
      .replace(/\.[^.]*$/, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^[^a-z]+|-+$/g, '') ||
    'sound';
  const id = i.id ?? freeId(base, taken);
  const own = {
    src: path.isAbsolute(file) ? path.relative(ctx.project.dir, file).split(path.sep).join('/') : file,
    offset: i.in,
    volume: i.volume,
    fadeIn: i.fadeIn,
    fadeOut: i.fadeOut,
  };
  const attrs = Object.fromEntries(Object.entries(own).flatMap(([k, v]) => (v === undefined || (k === 'offset' && v === 0) ? [] : [[k, attrSource(v)]])));
  tree = ok(editTree(tree, { edit: 'add', parent: root.id, element: { tag: 'Audio', id, attrs }, at: root.children.length }));
  const c = clocked(tree, [`${root.id}/${id}`]);
  if ('why' in c) throw new Error(c.why);
  tree = c.tree;
  for (const [attr, v] of [
    ['start', at],
    ['duration', dur],
  ] as const)
    tree = ok(editTree(tree, { edit: 'attr', element: c.names[0]!, attr, value: attrSource(+v.toFixed(6)) }));
  writeTsxTree(ctx.project.dir, rel, tree);
  return { composition: i.composition, element: { id, tag: 'Audio', start: at, end: +(at + dur).toFixed(6), attrs } };
}

type Adjustment = { composition: string; into?: string; id?: string; at?: number; curve?: unknown; lut?: string } & Record<string, unknown>;
const GRADE = ['exposure', 'contrast', 'saturation', 'temperature', 'tint', 'lutMix', 'opacity'];

export function tsxAddAdjustment(ctx: Context, rel: string, i: Adjustment) {
  if (i.curve !== undefined) throw new Error('a <Grade> in TSX has no curve: use exposure, contrast and a LUT');
  let tree: TsxTree = readTsx(ctx.project.dir, rel).tree;
  const root = tree.root[0]!;
  const into = i.into === undefined ? { path: [root.id], el: root } : findElement(tree, i.into);
  if ('why' in into) throw new Error(into.why);
  const id = i.id ?? 'grade';
  if (into.el.children.some((c) => c.id === id)) throw new Error(`${i.into ?? i.composition} has an element "${id}" already: pass another id`);
  const attrs: Record<string, string> = {};
  for (const k of GRADE) if (typeof i[k] === 'number') attrs[k] = attrSource(i[k]);
  const lut = i.lut === undefined ? undefined : keepLut(ctx.project.dir, i.lut);
  if (lut) attrs.lut = attrSource(lut.path);
  tree = ok(
    editTree(tree, {
      edit: 'add',
      parent: into.path.join('/'),
      element: { tag: 'Grade', id, attrs },
      at: Math.min(i.at ?? into.el.children.length, into.el.children.length),
    }),
  );
  writeTsxTree(ctx.project.dir, rel, tree);
  return { composition: i.composition, element: id, attrs, ...(lut ? { lut: lut.lut } : {}) };
}
