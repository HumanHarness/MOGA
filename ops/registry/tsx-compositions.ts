// Composition-level operations on a TSX composition (compositions/<name>.tsx), step 4 batch 3: get_composition reads
// it (the file as written and its tree, or one element), set_format changes its size and frame rate, delete_composition
// removes it with what was made from it, refused while another composition draws it; rename gives it a new name,
// and what imports it follows. Part of the operation registry
// (DP6).
import fs from 'node:fs';
import path from 'node:path';
import { findElement } from '../../core/tsx-attr.ts';
import { editTree } from '../../core/tsx-edits.ts';
import type { Context } from '../context.ts';
import { forget, renamed } from '../organize.ts';
import { readTsx, graphPath, writeTsxTree } from '../tsx-nodes.ts';
import { dropMade, dropMarks } from './made.ts';
import { evenSides, formatSize } from './editing.ts';
import { durationSeconds } from '../../core/rate.ts';
import { attrSource, ok } from './tsx-elements.ts';
import { IMPORT, tsxFiles, tsxOf, tsxUsedIn } from './tsx-read.ts';
import { printTree } from '../../core/tsx-tree.ts';
import { tsxCameras } from '../tsx-compile.ts';
import { layerRef, valueOf } from '../../core/tsx-values.ts';
import { refused, coded } from '../../core/error-code.ts';

const nameOf = (rel: string) => path.basename(rel, '.tsx');

export function tsxGetComposition(ctx: Context, rel: string, i: { name: string; element?: string; cameras?: boolean; frame?: number }) {
  const r = readTsx(ctx.project.dir, rel);
  if (i.cameras)
    return tsxCameras(ctx.project.dir, rel, i.frame).then((plan) => {
      const layers = r.tree.root[0]!.children;
      if (i.element) {
        const id = i.element;
        const chosen = plan.cameras.find((c) => c.id === id || r.tree.root[0]!.id + '/' + c.id === id);
        if (!chosen)
          throw new Error(`No Camera "${id}" in ${i.name}. Choose ${plan.cameras.map((c) => c.id).join(', ') || 'a camera after adding one with add_camera'}.`);
        plan.cameras = [chosen];
      }
      for (const c of plan.cameras) {
        const parent = layerRef(layers.find((x) => x.id === c.id)?.attrs.parent);
        if (parent) c.parent = parent;
      }
      return plan;
    });
  if (i.frame !== undefined) throw new Error('Use frame with cameras: true');
  if (!i.element) return { path: r.path, text: r.text, tree: r.tree };
  const f = findElement(r.tree, i.element);
  if ('why' in f) throw refused(f);
  return { path: f.path.join('/'), tsx: { id: f.el.id, tag: f.el.tag, attrs: f.el.attrs, children: f.el.children.map((c) => c.id) } };
}

export function tsxSetFormat(
  ctx: Context,
  rel: string,
  i: { format?: string; orientation?: string; width?: number; height?: number; fps?: number; duration?: number | string },
) {
  let tree = readTsx(ctx.project.dir, rel).tree;
  const root = tree.root[0]!;
  const num = (a: string, d: number) => {
    const v = root.attrs[a] === undefined ? null : valueOf(root.attrs[a]);
    return v?.kind === 'number' ? v.n : d;
  };
  const size = formatSize(i, { width: num('width', 1920), height: num('height', 1080) });
  evenSides(size);
  const fps = i.fps ?? num('fps', 30);
  // a duration in frames counts them at the new rate
  const meta = { width: size.width, height: size.height, fps, ...(i.duration !== undefined ? { duration: durationSeconds(i.duration, fps) } : {}) };
  for (const [attr, v] of Object.entries(meta)) tree = ok(editTree(tree, { edit: 'attr', element: root.id, attr, value: attrSource(v) }));
  writeTsxTree(ctx.project.dir, rel, tree);
  return { composition: nameOf(rel), meta: { duration: num('duration', 0), ...meta } };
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

/** rename of a TSX composition: its file (and its graph view's places) under the new name, its root's id, and every
 * TSX composition that imports it importing the new file, by the same tag. */
export function tsxRenameComposition(ctx: Context, rel: string, i: { kind: string; from: string; to: string }) {
  const dir = ctx.project.dir;
  if (!/^[A-Za-z0-9][\w-]*$/.test(i.to)) throw new Error(`"${i.to}" is not a composition's name: letters, digits, - and _`);
  const to = `compositions/${i.to}.tsx`;
  if (fs.existsSync(path.join(dir, to)) || ctx.project.list('compositions').includes(i.to))
    throw coded('composition/taken', { name: i.to }, `there is already a composition "${i.to}"`);
  const updated: string[] = [];
  for (const f of tsxFiles(dir)) {
    if (f === rel) continue;
    const r = readTsx(dir, f);
    let hit = false;
    const tops = r.tree.tops.map((t) => {
      const m = IMPORT.exec(t.src);
      if (!m || path.posix.join(path.posix.dirname(f), m[2]!) !== rel) return t;
      hit = true;
      const next = `./${path.posix.relative(path.posix.dirname(f), to)}`.replace(/^\.\/\.\.\//, '../');
      return { ...t, id: `import:${next}`, src: t.src.replace(m[2]!, next) };
    });
    if (!hit) continue;
    writeTsxTree(dir, f, { ...r.tree, tops });
    updated.push(f);
  }
  const r = readTsx(dir, rel);
  const root = r.tree.root[0]!;
  fs.writeFileSync(path.join(dir, to), printTree({ ...r.tree, root: [{ ...root, id: root.id === nameOf(rel) ? i.to : root.id }] }));
  fs.rmSync(path.join(dir, rel));
  if (fs.existsSync(path.join(dir, graphPath(rel)))) fs.renameSync(path.join(dir, graphPath(rel)), path.join(dir, graphPath(to)));
  // its library folder and tags
  renamed(ctx.project, { kind: 'composition', name: nameOf(rel) }, { kind: 'composition', name: i.to });
  return { kind: 'composition' as const, from: i.from, to: i.to, updated };
}
