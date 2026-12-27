// set_layers on a TSX composition (compositions/<name>.tsx): a layer row's switches written as attributes of its
// element, each only when set (docs/decisions/tsx-format.md): off, solo, muted, locked and label. On any element drawn
// on the clock; a layer's node has none (its wires say whether it draws). Part of the operation registry (DP6).
import { findElement } from '../../core/tsx-attr.ts';
import { editTree } from '../../core/tsx-edits.ts';
import { isWired, type TsxTree } from '../../core/tsx-tree.ts';
import type { Context } from '../context.ts';
import { readTsx, writeTsxTree } from '../tsx-nodes.ts';
import { attrSource, ok } from './tsx-elements.ts';
import { refused } from '../../core/error-code.ts';

const SWITCHES = ['off', 'solo', 'muted', 'locked'] as const;

export function tsxSetLayers(
  ctx: Context,
  rel: string,
  i: { elements: string[]; off?: boolean; solo?: boolean; muted?: boolean; locked?: boolean; label?: string | null },
) {
  let tree: TsxTree = readTsx(ctx.project.dir, rel).tree;
  const names: string[] = [];
  for (const name of i.elements) {
    const f = findElement(tree, name);
    if ('why' in f) throw refused(f);
    if (f.path.length < 2) throw new Error('the composition itself has no layer switches');
    if (isWired(f.parent, f.el)) throw new Error(`\`${f.path.join('/')}\`: a layer's node has no switches: switch its layer`);
    const at = f.path.join('/');
    const set = (attr: string, src: string | null) => {
      if (src === null && !(attr in f.el.attrs)) return;
      tree = ok(editTree(tree, { edit: 'attr', element: at, attr, value: src }));
    };
    for (const s of SWITCHES) if (i[s] !== undefined) set(s, i[s] ? attrSource(true) : null);
    if (i.label !== undefined) set('label', i.label === null ? null : attrSource(i.label));
    names.push(f.el.id);
  }
  writeTsxTree(ctx.project.dir, rel, tree);
  return { elements: names };
}
