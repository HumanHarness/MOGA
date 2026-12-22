// One attribute of any element in a TSX file, set or taken away (set_tsx_attr): the parameter panel's write, and the
// first general edit of a composition's tree that is not a layer's nodes (core/node-edits.ts keeps those). An element
// is named by its id, or, where ids repeat under different parents, by the ids from the root down joined with `/`.
// Pure: ops/tsx-nodes.ts reads the file, writes the tree this answers and prints it.
import { canonValue, type TsxEl, type TsxTree } from './tsx-tree.ts';
import type { Refusal } from './error-code.ts';
import { sharedOf, withShared, writtenValue } from './tsx-shared.ts';

export type AttrWritten = { ok: true; tree: TsxTree } | ({ ok: false } & Refusal);
const refuse = (r: string | Refusal): AttrWritten => ({ ok: false, ...(typeof r === 'string' ? { why: r } : r) });

/** A layer's node wires (core/node-edits.ts): link and unlink change them, never a value. */
const WIRING = new Set(['in', 'of', 'map']);

/** Every element of the tree with its path of ids from the root, and its parent's tag. */
function walk(els: TsxEl[], up: string[] = [], parent?: string): { el: TsxEl; path: string[]; parent?: string }[] {
  return els.flatMap((el) => {
    const path = [...up, el.id];
    return [{ el, path, parent }, ...walk(el.children, path, el.tag)];
  });
}

/** The element `name` names: an id found once in the tree, or a path of ids from the root (`layers/badge/bar`), or from
 * under the root as timeline_rows names its rows (`badge/bar`). */
export function findElement(tree: TsxTree, name: string): { path: string[]; parent?: string; el: TsxEl } | Refusal {
  const all = walk(tree.root);
  const full = all.filter((e) => e.path.join('/') === name);
  const hits = !name.includes('/') ? all.filter((e) => e.el.id === name) : full.length ? full : all.filter((e) => e.path.slice(1).join('/') === name);
  if (hits.length === 1) return hits[0]!;
  if (hits.length === 0) return { why: `there is no element \`${name}\``, code: 'element/missing', args: { id: name } };
  return { why: `\`${name}\` is the id of ${hits.length} elements: name one by its path, ${hits.map((h) => `\`${h.path.join('/')}\``).join(' or ')}` };
}

/** The tree with the element at this path of ids swapped for what `change` makes of it. */
export function swapAt(els: TsxEl[], path: string[], change: (e: TsxEl) => TsxEl): TsxEl[] {
  const [head, ...rest] = path;
  return els.map((e) => (e.id !== head ? e : rest.length ? { ...e, children: swapAt(e.children, rest, change) } : change(e)));
}

/** set_tsx_attr: one attribute of one element, as source text (`"text"` or `{expression}`, canonical), or null to take
 * it away. Refused, with why: an element not found or not one, its id (a rename), a layer node's wires (link and
 * unlink), a name that is not an attribute's, a value that is neither text nor an expression. */
export function setAttr(tree: TsxTree, element: string, attr: string, src: string | null): AttrWritten {
  const at = findElement(tree, element);
  if ('why' in at) return refuse(at);
  if (attr === 'id') return refuse('`id` names the element: rename it instead');
  if (at.parent === 'Layer' && WIRING.has(attr)) return refuse(`\`${attr}\` is a wire of layer \`${at.path.at(-2)}\`: link or unlink the nodes`);
  // a name, or a namespaced one (`param:speed`, an Html page's parameter: docs/decisions/html-pages.md)
  if (!/^(?:[A-Za-z_]\w*:)?[A-Za-z_][\w-]*$/.test(attr)) return refuse(`\`${attr}\` is not an attribute's name`);
  let value: string | undefined;
  if (src !== null) {
    value = canonValue(src);
    if (!/^(".*"|\{[\s\S]*\})$/.test(value)) return refuse(`a value is written "text" or {expression}; \`${src}\` is neither`);
  } else if (!(attr in at.el.attrs)) return refuse(`\`${at.path.join('/')}\` has no \`${attr}\` to take away`);
  // an attribute naming a file's shared value (`opacity={fade}`) shares one definition with every element naming it:
  // a new written value goes into the const, so all of them change, as the preview shows; a function or a removal is
  // this element's own
  const shared = value === undefined ? undefined : sharedOf(tree, at.el.attrs[attr]);
  const written = value === undefined ? undefined : writtenValue(value);
  if (shared && 'why' in shared) return refuse(`\`${shared.name}\` ${shared.why}, so it is not shared: write it as one \`const ${shared.name} = …;\``);
  if (shared && written !== undefined) return { ok: true, tree: withShared(tree, shared.name, written) };
  const change = (e: TsxEl): TsxEl => {
    const attrs = { ...e.attrs };
    if (value === undefined) delete attrs[attr];
    else attrs[attr] = value;
    return { ...e, attrs };
  };
  return { ok: true, tree: { ...tree, root: swapAt(tree.root, at.path, change) } };
}
