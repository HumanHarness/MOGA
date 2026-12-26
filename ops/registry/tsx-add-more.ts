// add_sound and add_adjustment on a TSX composition (compositions/<name>.tsx). A sound is an <Audio> on top of the
// composition, from `at` for `dur` seconds or to the composition's end, `in` seconds into its file. An adjustment is a <Grade> with no children: it grades what is
// drawn before it in the element it is in. A code element is an <Html> page (docs/decisions/html-pages.md): its page
// kept at pages/<id>.html, its parameters declared in the page's application/moga+json block and keyed on the element
// as param:<name>. One change, one undo each. Part of the operation registry (DP6).
import { relPath } from '../rel.ts';
import { parseCube } from '../../core/grade.ts';
import fs from 'node:fs';
import path from 'node:path';
import { editTree } from '../../core/tsx-edits.ts';
import { freeId, type TsxTree } from '../../core/tsx-tree.ts';
import { valueOf } from '../../core/tsx-values.ts';
import type { Context } from '../context.ts';
import { MEDIA_REF, pathOf, tsxSrc } from '../media-ids.ts';
import { readTsx, writeTsxTree } from '../tsx-nodes.ts';
import { attrSource, ok } from './tsx-elements.ts';
import { findElement } from '../../core/tsx-attr.ts';
import { coded, refused } from '../../core/error-code.ts';
import { layerOnly } from '../../core/tsx-tracks.ts';

/** A .cube LUT kept in the project: one outside it is copied to media/luts/. Its project path and what it is. */
function keepLut(dir: string, file: string): { path: string; lut: { title?: string; size: number } } {
  const from = path.resolve(dir, file);
  if (!from.toLowerCase().endsWith('.cube')) throw new Error('lut must be a .cube file');
  const text = fs.readFileSync(from, 'utf8');
  const cube = parseCube(text);
  const lut = { size: cube.size, ...(cube.title ? { title: cube.title } : {}) };
  const inProject = !path.relative(path.join(dir, 'media'), from).startsWith('..');
  const dest = inProject ? from : path.join(dir, 'media', 'luts', path.basename(from));
  if (!inProject) {
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    if (fs.existsSync(dest) && fs.readFileSync(dest, 'utf8') !== text)
      throw new Error(`${relPath(dir, dest)} exists already with another LUT: rename the file`);
    fs.writeFileSync(dest, text);
  }
  return { path: relPath(dir, dest), lut };
}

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
  const taken = new Set(root.children.map((c) => c.id));
  if (i.id && taken.has(i.id)) throw coded('element/taken', { id: i.id }, `there is already an element "${i.id}"`);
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
    src: tsxSrc(ctx.project.dir, file),
    offset: i.in,
    volume: i.volume,
    fadeIn: i.fadeIn,
    fadeOut: i.fadeOut,
  };
  const attrs = Object.fromEntries(Object.entries(own).flatMap(([k, v]) => (v === undefined || (k === 'offset' && v === 0) ? [] : [[k, attrSource(v)]])));
  tree = ok(editTree(tree, { edit: 'add', parent: root.id, element: { tag: 'Audio', id, attrs }, at: root.children.length }));
  for (const [attr, v] of [
    ['start', at],
    ['duration', dur],
  ] as const)
    tree = ok(editTree(tree, { edit: 'attr', element: `${root.id}/${id}`, attr, value: attrSource(+v.toFixed(6)) }));
  writeTsxTree(ctx.project.dir, rel, tree);
  return { composition: i.composition, element: { id, tag: 'Audio', start: at, end: +(at + dur).toFixed(6), attrs } };
}

type Adjustment = { composition: string; into?: string; id?: string; at?: number; curve?: unknown; lut?: string } & Record<string, unknown>;
const GRADE = ['exposure', 'contrast', 'saturation', 'temperature', 'tint', 'lutMix', 'opacity'];

export function tsxAddAdjustment(ctx: Context, rel: string, i: Adjustment) {
  let tree: TsxTree = readTsx(ctx.project.dir, rel).tree;
  layerOnly(tree, 'an adjustment (grade)');
  const root = tree.root[0]!;
  const into = i.into === undefined ? { path: [root.id], el: root } : findElement(tree, i.into);
  if ('why' in into) throw refused(into);
  const id = i.id ?? 'grade';
  if (into.el.children.some((c) => c.id === id))
    throw coded('element/taken', { id }, `${i.into ?? i.composition} has an element "${id}" already: pass another id`);
  const attrs: Record<string, string> = {};
  for (const k of GRADE) if (typeof i[k] === 'number') attrs[k] = attrSource(i[k]);
  if (i.curve !== undefined) attrs.curve = `{${JSON.stringify(i.curve)}}`;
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

type Code = {
  composition: string;
  html?: string;
  file?: string;
  into?: string;
  id?: string;
  x?: number;
  y?: number;
  w?: number;
  h?: number;
  start?: number;
  drive?: string;
  seed?: number;
  radius?: number;
  params?: Record<string, { type?: string; label?: string; min?: number; max?: number; default?: unknown }>;
};
const PARAM_TYPES: Record<string, string> = { number: 'number', color: 'color', text: 'string' };
const BLOCK = /<script\s+type=["']application\/moga\+json["']/i;

export function tsxAddCode(ctx: Context, rel: string, i: Code) {
  if ((i.html === undefined) === (i.file === undefined)) throw new Error('give the page as html or as file, one of the two');
  const no = (['start', 'seed', 'radius'] as const).filter((k) => i[k] !== undefined);
  if (i.drive !== undefined && i.drive !== 'auto') no.push('drive' as never);
  if (no.length) throw new Error(`an <Html> page in TSX takes no ${no.join(', ')}: its page keeps its own time and seed (docs/decisions/html-pages.md)`);
  const dir = ctx.project.dir;
  const id = i.id ?? 'code';
  const inside = i.file !== undefined && !path.relative(dir, path.resolve(dir, i.file)).startsWith('..');
  let page = i.html ?? fs.readFileSync(path.resolve(dir, i.file!), 'utf8');
  const src = inside && !i.params ? path.relative(dir, path.resolve(dir, i.file!)).split(path.sep).join('/') : `pages/${id}.html`;
  const params = Object.entries(i.params ?? {});
  if (params.length) {
    if (BLOCK.test(page)) throw new Error('the page declares its parameters already (its application/moga+json block): give no params');
    const declared: Record<string, Record<string, unknown>> = {};
    for (const [name, d] of params) {
      const type = PARAM_TYPES[d.type ?? 'number'];
      if (!type) throw new Error(`a page's parameter is a number, a color or a text, not a ${d.type} (${name})`);
      if (d.default === undefined) throw new Error(`parameter ${name} needs a default`);
      declared[name] = {
        type,
        default: d.default,
        ...(d.min !== undefined ? { min: d.min } : {}),
        ...(d.max !== undefined ? { max: d.max } : {}),
        ...(d.label ? { label: d.label } : {}),
      };
    }
    const block = `<script type="application/moga+json">\n${JSON.stringify({ params: declared }, null, 2)}\n</script>\n`;
    page = /<head[^>]*>/i.test(page) ? page.replace(/<head[^>]*>/i, (h) => `${h}\n${block}`) : block + page;
  }
  let tree: TsxTree = readTsx(dir, rel).tree;
  const root = tree.root[0]!;
  const into = i.into === undefined ? { path: [root.id], el: root } : findElement(tree, i.into);
  if ('why' in into) throw refused(into);
  const num = (a: string, d: number) => ((v) => (v.kind === 'number' ? v.n : d))(valueOf(root.attrs[a] ?? `{${d}}`));
  const had = into.el.children.find((c) => c.id === id);
  if (had && had.tag !== 'Html') throw new Error(`${i.into ?? i.composition} has a <${had.tag}> "${id}" already: pass another id`);
  const box = { x: i.x, y: i.y, w: i.w, h: i.h };
  if (!had)
    Object.assign(box, { x: i.x ?? num('width', 1920) / 2, y: i.y ?? num('height', 1080) / 2, w: i.w ?? num('width', 1920), h: i.h ?? num('height', 1080) });
  const attrs: Record<string, string> = { ...had?.attrs, src: attrSource(src) };
  for (const [k, v] of Object.entries(box)) if (v !== undefined) attrs[k] = attrSource(v);
  for (const [name, d] of params) attrs[`param:${name}`] = attrSource(d.default);
  delete attrs.id;
  if (had) for (const [attr, value] of Object.entries(attrs)) tree = ok(editTree(tree, { edit: 'attr', element: [...into.path, id].join('/'), attr, value }));
  else tree = ok(editTree(tree, { edit: 'add', parent: into.path.join('/'), element: { tag: 'Html', id, attrs }, at: into.el.children.length }));
  if (src.startsWith('pages/')) {
    fs.mkdirSync(path.join(dir, 'pages'), { recursive: true });
    fs.writeFileSync(path.join(dir, src), page);
  }
  writeTsxTree(dir, rel, tree);
  return { composition: i.composition, element: id, src, ...(had ? { updated: true } : {}), bytes: page.length };
}
