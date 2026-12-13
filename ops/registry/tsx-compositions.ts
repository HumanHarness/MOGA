// Composition-level operations on a TSX composition (compositions/<name>.tsx), step 4 batch 3: get_composition reads
// it (the file as written and its tree, or one element), set_format changes its size and frame rate, delete_composition
// removes it with what was made from it, refused while another composition draws it. Part of the operation registry
// (DP6).
import fs from 'node:fs';
import path from 'node:path';
import { findElement } from '../../core/tsx-attr.ts';
import { editTree } from '../../core/tsx-edits.ts';
import type { Context } from '../context.ts';
import { forget } from '../organize.ts';
import { readTsx, graphPath, writeTsxTree } from '../tsx-nodes.ts';
import { dropMade, dropMarks } from './made.ts';
import { evenSides, formatSize } from './editing.ts';
import { attrSource, ok } from './tsx-elements.ts';
import { tsxOf, tsxUsedIn } from './tsx-read.ts';
import { valueOf } from '../../core/tsx-values.ts';

const nameOf = (rel: string) => path.basename(rel, '.tsx');

export function tsxGetComposition(ctx: Context, rel: string, i: { name: string; element?: string }) {
  const r = readTsx(ctx.project.dir, rel);
  if (!i.element) return { path: r.path, text: r.text, tree: r.tree };
  const f = findElement(r.tree, i.element);
  if ('why' in f) throw new Error(f.why);
  return { path: f.path.join('/'), tsx: { id: f.el.id, tag: f.el.tag, attrs: f.el.attrs, children: f.el.children.map((c) => c.id) } };
}

export function tsxSetFormat(ctx: Context, rel: string, i: { format?: string; orientation?: string; width?: number; height?: number; fps?: number }) {
  let tree = readTsx(ctx.project.dir, rel).tree;
  const root = tree.root[0]!;
  const num = (a: string, d: number) => {
    const v = root.attrs[a] === undefined ? null : valueOf(root.attrs[a]);
    return v?.kind === 'number' ? v.n : d;
  };
  const size = formatSize(i, { width: num('width', 1920), height: num('height', 1080) });
  evenSides(size);
  const meta = { width: size.width, height: size.height, fps: i.fps ?? num('fps', 30) };
  for (const [attr, v] of Object.entries(meta)) tree = ok(editTree(tree, { edit: 'attr', element: root.id, attr, value: attrSource(v) }));
  writeTsxTree(ctx.project.dir, rel, tree);
  return { composition: nameOf(rel), meta: { ...meta, duration: num('duration', 0) } };
}

export async function tsxDeleteComposition(ctx: Context, rel: string, i: { name: string; examples?: 'keep' | 'delete' }) {
  const users = await tsxUsedIn(ctx, rel);
  if (users.length) throw new Error(`${rel} is drawn in ${[...new Set(users.map((u) => u.composition))].join(', ')}: remove those elements first`);
  const dir = ctx.project.dir;
  fs.rmSync(path.join(dir, rel));
  fs.rmSync(path.join(dir, graphPath(rel)), { force: true });
  const name = nameOf(rel);
  forget(ctx.project, { kind: 'composition', name });
  return { deleted: name, ...dropMade(ctx, name), ...dropMarks(ctx, (e) => e.composition === name, i.examples) };
}

/** The TSX composition `name` names (get_composition and delete_composition call it name, not composition). */
export const byName = (ctx: Context, i: { name?: string }) => tsxOf(ctx, { composition: i.name });
