// nest_elements on a TSX composition (compositions/<name>.tsx), as After Effects' Pre-compose: elements of the
// composition itself moved into a new TSX composition of its size, frame rate and ground, which starts at the first of
// them and lasts until the last ends (their times shifted back by as much), imported and drawn in their place, where
// the first of them was in the drawing order. Part of the operation registry (DP6).
import fs from 'node:fs';
import path from 'node:path';
import { findElement } from '../../core/tsx-attr.ts';
import { timeEdit, windowOf } from '../../core/tsx-time.ts';
import { printTree, type TsxEl, type TsxTree } from '../../core/tsx-tree.ts';
import type { Context } from '../context.ts';
import { readTsx, writeTsxTree } from '../tsx-nodes.ts';
import { attrSource, ok } from './tsx-elements.ts';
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
  const tag = i.name.replace(/(^|[^A-Za-z0-9])([a-z0-9])/g, (_, _s, c: string) => c.toUpperCase()).replace(/^(?=[^A-Z])/, 'C');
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
