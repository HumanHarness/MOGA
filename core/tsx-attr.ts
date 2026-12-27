// One attribute of any element in a TSX file, set or taken away (set_tsx_attr): the parameter panel's write, and the
// first general edit of a composition's tree that is not a layer's nodes (core/node-edits.ts keeps those). An element
// is named by its id, or, where ids repeat under different parents, by the ids from the root down joined with `/`.
// Pure: ops/tsx-nodes.ts reads the file, writes the tree this answers and prints it.
import { canonValue, isPictureEffect, type TsxEl, type TsxTree } from './tsx-tree.ts';
import type { Refusal } from './error-code.ts';
import { sharedOf, withShared, writtenValue } from './tsx-shared.ts';

export type AttrWritten = { ok: true; tree: TsxTree } | ({ ok: false } & Refusal);
const refuse = (r: string | Refusal): AttrWritten => ({ ok: false, ...(typeof r === 'string' ? { why: r } : r) });

/** A layer's node wires (core/node-edits.ts): link and unlink change them, never a value. */
const WIRING = new Set(['in', 'of', 'map']);

type Found = { el: TsxEl; path: string[]; parent?: string };
/** A tree's elements by each way they are named: `ids` by id, `full` by path from the root, `under` by path from under it;
 * `beside`, the list each element stands in; and `within`, the tag of what holds it. */
type Names = Record<'ids' | 'full' | 'under', Map<string, Found[]>> & { beside: Map<TsxEl, TsxEl[]>; within: Map<TsxEl, string> };

/** Each tree's names, worked out once: a panel looks up every row's element, and walking the whole tree for each made a
 * write cost the square of the film's size (#1834). A tree is never changed in place (every edit answers a new `root`),
 * so what was worked out for one stays true. */
const named = new WeakMap<TsxEl[], Names>();
function namesOf(root: TsxEl[]): Names {
  const kept = named.get(root);
  if (kept) return kept;
  const names: Names = { ids: new Map(), full: new Map(), under: new Map(), beside: new Map(), within: new Map() };
  const put = (m: Map<string, Found[]>, name: string, f: Found) => {
    const same = m.get(name);
    if (same) same.push(f);
    else m.set(name, [f]);
  };
  const walk = (els: TsxEl[], up: string[], parent?: string) => {
    for (const el of els) {
      const f: Found = { el, path: [...up, el.id], parent };
      if (!names.beside.has(el)) names.beside.set(el, els);
      if (parent && !names.within.has(el)) names.within.set(el, parent);
      put(names.ids, el.id, f);
      put(names.full, f.path.join('/'), f);
      put(names.under, f.path.slice(1).join('/'), f);
      walk(el.children, f.path, el.tag);
    }
  };
  walk(root, []);
  named.set(root, names);
  return names;
}

/** The element at this path of ids from the root: the first there where siblings share an id. */
export const elementAt = (tree: TsxTree, path: string[]): TsxEl | undefined => namesOf(tree.root).full.get(path.join('/'))?.[0]!.el;

/** The list of the tree an element stands in, itself included; null for one that is not in the tree. */
export const besideOf = (tree: TsxTree, el: TsxEl): TsxEl[] | null => namesOf(tree.root).beside.get(el) ?? null;

/** Whether an element of the tree is an effect of the video or the image that holds it. */
export const inPicture = (tree: TsxTree, el: TsxEl): boolean => isPictureEffect(namesOf(tree.root).within.get(el), el);

/** The element `name` names: an id found once in the tree, or a path of ids from the root (`layers/badge/bar`), or from
 * under the root as timeline_rows names its rows (`badge/bar`). */
export function findElement(tree: TsxTree, name: string): { path: string[]; parent?: string; el: TsxEl } | Refusal {
  const { ids, full, under } = namesOf(tree.root);
  const hits = (name.includes('/') ? (full.get(name) ?? under.get(name)) : ids.get(name)) ?? [];
  if (hits.length === 1) return hits[0]!;
  if (hits.length === 0) return { why: `there is no element \`${name}\``, code: 'element/missing', args: { id: name } };
  return { why: `\`${name}\` is the id of ${hits.length} elements: name one by its path, ${hits.map((h) => `\`${h.path.join('/')}\``).join(' or ')}` };
}

/** The element `name` names as the place other elements go in: as findElement, but the file's root by its id alone even
 * when an element in it has the same id (a video's clip named after the composition it was dropped in), as nothing else
 * can name the root. An element of that id is named by its path. */
export function findPlace(tree: TsxTree, name: string): ReturnType<typeof findElement> {
  const root = tree.root.filter((e) => e.id === name);
  return root.length === 1 ? { path: [name], el: root[0]! } : findElement(tree, name);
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
  if (src !== null && attr === 'in' && isPictureEffect(at.parent, at.el))
    return refuse(`\`${at.path.join('/')}\` takes no \`in\`: the effects of a <${at.parent}> run in the order written`);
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
