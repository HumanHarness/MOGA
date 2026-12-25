// Composition-level operations on a TSX composition (compositions/<name>.tsx), step 4 batch 3: get_composition reads
// it (the file as written and its tree, or one element), set_format changes its size, frame rate and background, delete_composition
// removes it with what was made from it, refused while another composition draws it; rename gives it a new name,
// and what imports it follows. Part of the operation registry
// (DP6).
import { Library } from '../library.ts';
import type { Example } from '../../core/library.ts';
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
import { tsxOf } from './tsx-read.ts';
import { IMPORT, tsxUsedIn } from './tsx-used-in.ts';
import { metaOf, withMeta, type TsxMeta } from '../tsx-meta.ts';
import { hasParts, partsFolder, tsxFiles } from '../tsx-files.ts';
import { printTree } from '../../core/tsx-tree.ts';
import { valueOf } from '../../core/tsx-values.ts';
import { refused, coded } from '../../core/error-code.ts';

const nameOf = (rel: string) => path.basename(rel, '.tsx');

export function tsxGetComposition(ctx: Context, rel: string, i: { name: string; element?: string }) {
  const r = readTsx(ctx.project.dir, rel);
  if (!i.element) return { path: r.path, text: r.text, tree: r.tree };
  const f = findElement(r.tree, i.element);
  if ('why' in f) throw refused(f);
  return { path: f.path.join('/'), tsx: { id: f.el.id, tag: f.el.tag, attrs: f.el.attrs, children: f.el.children.map((c) => c.id) } };
}

export function tsxSetFormat(
  ctx: Context,
  rel: string,
  i: { format?: string; orientation?: string; width?: number; height?: number; fps?: number; duration?: number | string; background?: string },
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
  for (const [attr, v] of Object.entries({ ...meta, ...(i.background ? { background: i.background } : {}) }))
    tree = ok(editTree(tree, { edit: 'attr', element: root.id, attr, value: attrSource(v) }));
  writeTsxTree(ctx.project.dir, rel, tree);
  return { composition: nameOf(rel), meta: { duration: num('duration', 0), ...meta } };
}

/** `set_label` on a TSX composition: its label and icon are in its meta; null takes one away. */
export function tsxSetLabel(ctx: Context, rel: string, i: { element?: string; label?: string | null; icon?: string | null }) {
  if (i.element) throw new Error(`a group of a TSX composition has no colour label or icon: label ${nameOf(rel)} itself, without element`);
  const { tree } = readTsx(ctx.project.dir, rel);
  const next = withMeta(tree, {
    ...(i.label !== undefined ? { label: i.label ?? undefined } : {}),
    ...(i.icon !== undefined ? { icon: i.icon ?? undefined } : {}),
  } as Partial<TsxMeta>);
  writeTsxTree(ctx.project.dir, rel, next);
  const { label, icon } = metaOf(next);
  return { composition: nameOf(rel), label: label ?? null, icon: icon ?? null };
}

export async function tsxDeleteComposition(ctx: Context, rel: string, i: { name: string; examples?: 'keep' | 'delete' }) {
  const users = await tsxUsedIn(ctx, rel);
  if (users.length) throw new Error(`${rel} is drawn in ${[...new Set(users.map((u) => u.composition))].join(', ')}: remove those elements first`);
  const dir = ctx.project.dir;
  fs.rmSync(path.join(dir, rel));
  fs.rmSync(path.join(dir, graphPath(rel)), { force: true });
  fs.rmSync(path.join(dir, partsFolder(rel)), { recursive: true, force: true });
  const name = nameOf(rel);
  forget(ctx.project, { kind: 'composition', name });
  return { deleted: name, ...dropMade(ctx, name), ...dropMarks(ctx, (e) => e.composition === name, i.examples) };
}

/** The TSX composition `name` names (get_composition and delete_composition call it name, not composition). */
export const byName = (ctx: Context, i: { name?: string }) => tsxOf(ctx, { composition: i.name });

/** rename of a TSX composition: its file (with its graph view's places and the folder of its parts) under the new name,
 * its root's id, and every file of a film that imports it importing the new file, by the same tag. */
export function tsxRenameComposition(ctx: Context, rel: string, i: { kind: string; from: string; to: string }) {
  const dir = ctx.project.dir;
  if (!/^[A-Za-z0-9][\w-]*$/.test(i.to)) throw new Error(`"${i.to}" is not a composition's name: letters, digits, - and _`);
  const to = `compositions/${i.to}.tsx`;
  if (fs.existsSync(path.join(dir, to)) || ctx.project.list('compositions').includes(i.to))
    throw coded('composition/taken', { name: i.to }, `there is already a composition "${i.to}"`);
  if (hasParts(dir, to)) throw new Error(`${partsFolder(to)}/ is there already: "${i.to}" would take its files as its parts`);
  const now = (f: string) => (f === rel ? to : f.startsWith(`${partsFolder(rel)}/`) ? partsFolder(to) + f.slice(partsFolder(rel).length) : f);
  /** a file's tree with its imports of the composition and its parts from where both are now */
  const following = (f: string) => {
    const { tree } = readTsx(dir, f);
    let hit = false;
    const tops = tree.tops.map((t) => {
      const m = IMPORT.exec(t.src);
      if (!m || !/^\.\.?\//.test(m[2]!)) return t;
      const next = path.posix.relative(path.posix.dirname(now(f)), now(path.posix.join(path.posix.dirname(f), m[2]!))).replace(/^(?!\.\.\/)/, './');
      if (next === m[2]) return t;
      hit = true;
      return { ...t, id: `import:${next}`, src: t.src.replace(m[2]!, next) };
    });
    return hit ? { ...tree, tops } : null;
  };
  const updated: string[] = [];
  for (const f of tsxFiles(dir)) {
    const tree = f === rel ? null : following(f);
    if (!tree) continue;
    writeTsxTree(dir, f, tree);
    if (now(f) === f) updated.push(f);
  }
  const r = { tree: following(rel) ?? readTsx(dir, rel).tree };
  const root = r.tree.root[0]!;
  fs.writeFileSync(path.join(dir, to), printTree({ ...r.tree, root: [{ ...root, id: root.id === nameOf(rel) ? i.to : root.id }] }));
  fs.rmSync(path.join(dir, rel));
  if (fs.existsSync(path.join(dir, graphPath(rel)))) fs.renameSync(path.join(dir, graphPath(rel)), path.join(dir, graphPath(to)));
  if (hasParts(dir, rel)) {
    // Windows renames no folder over another, not even an empty one
    fs.rmSync(path.join(dir, partsFolder(to)), { recursive: true, force: true });
    fs.renameSync(path.join(dir, partsFolder(rel)), path.join(dir, partsFolder(to)));
  }
  // its library folder and tags
  renamed(ctx.project, { kind: 'composition', name: nameOf(rel) }, { kind: 'composition', name: i.to });
  // feedback judged on it stays on it
  const lib = new Library(ctx.project);
  for (const e of lib.examples({ all: true }))
    if (e.composition === nameOf(rel)) {
      const { address: _a, gone: _g, ...own } = e as Example & { address?: string; gone?: boolean };
      lib.save({ ...own, composition: i.to });
      updated.push(`example:${e.id}`);
    }
  return { kind: 'composition' as const, from: i.from, to: i.to, updated };
}
