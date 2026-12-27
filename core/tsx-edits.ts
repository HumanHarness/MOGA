// The general edits of a composition written in TSX that change its shape, beside an attribute set (core/tsx-attr.ts):
// an element added under a parent, deleted, moved to another parent or place, renamed (edit_tsx). Each is taken or
// refused with why, and a refused one changes nothing. A layer's nodes are not edited here: they are wired to each other
// (in, of, map), and core/node-edits.ts adds, deletes and renames them with their wires (write_tsx_nodes). Pure:
// ops/tsx-nodes.ts reads the file, writes the tree this answers and prints it.
import { importedTags, canonValue, freeId, isPicture, isWired, unwiredEnd, withId, type TsxEl, type TsxTree } from './tsx-tree.ts';
import { valueOf, sourceOf } from './tsx-values.ts';
import { findElement, findPlace, setAttr, swapAt, type AttrWritten } from './tsx-attr.ts';
import type { Refusal } from './error-code.ts';

/** One edit of a TSX file's elements, as the Studio, MCP and agents send it. Elements are named by id, or by their
 * path of ids from the root where ids repeat (core/tsx-attr.ts findElement). */
export type TsxEdit =
  | { edit: 'attr'; element: string; attr: string; value: string | null }
  | { edit: 'add'; parent: string; element: { tag: string; id?: string; attrs?: Record<string, string> }; at?: number }
  | { edit: 'delete'; elements: string[] }
  | { edit: 'move'; element: string; to: string; at?: number }
  | { edit: 'rename'; element: string; to: string };

const refuse = (r: string | Refusal): AttrWritten => ({ ok: false, ...(typeof r === 'string' ? { why: r } : r) });
const ID = /^[A-Za-z_][\w-]*$/;
const TAG = /^[A-Za-z_][\w]*(\.[A-Za-z_][\w]*)*$/;
const NAME = /^(?:[A-Za-z_]\w*:)?[A-Za-z_][\w-]*$/;

/** The kinds that are a picture's effect whatever they are written with. */
const PICTURE_EFFECTS = new Set(['Grade', 'Blur', 'Glow', 'Shadow', 'Displace', 'Output', 'Draw']);

/** The element at this path of ids. */
const at = (tree: TsxTree, path: string[]): TsxEl => {
  let els = tree.root;
  let el: TsxEl | undefined;
  for (const id of path) {
    el = els.find((e) => e.id === id)!;
    els = el.children;
  }
  return el!;
};

/** The tree with the children of the element at `path` (the root's list for []) changed. */
const withChildren = (tree: TsxTree, path: string[], change: (c: TsxEl[]) => TsxEl[]): TsxTree =>
  path.length ? { ...tree, root: swapAt(tree.root, path, (e) => ({ ...e, children: change(e.children) })) } : { ...tree, root: change(tree.root) };

function add(tree: TsxTree, e: Extract<TsxEdit, { edit: 'add' }>): AttrWritten {
  const p = findPlace(tree, e.parent);
  if ('why' in p) return refuse(p);
  if (p.el.tag === 'Layer') return refuse(`\`${p.path.join('/')}\` is a layer: add a node to it with write_tsx_nodes, which wires it`);
  if (p.el.tag === '{map}') return refuse(`\`${p.path.join('/')}\` is a list drawn item by item: it holds one element, its template`);
  const { tag } = e.element;
  if (!TAG.test(tag)) return refuse(`\`${tag}\` is not an element's tag`);
  if (isPicture(p.el) && (PICTURE_EFFECTS.has(tag) || isWired(p.el.tag, { tag, attrs: e.element.attrs ?? {} })))
    return refuse(`<${tag}> is a picture effect: add it to \`${p.path.join('/')}\` with write_tsx_nodes, which wires it`);
  const taken = new Set(p.el.children.map((c) => c.id));
  const id = e.element.id ?? freeId(tag.toLowerCase().replace(/\./g, '-'), taken);
  if (!ID.test(id)) return refuse(`\`${id}\` is not an id: a letter first, then letters, digits, - or _`);
  if (taken.has(id)) return refuse(`\`${id}\` is taken under \`${p.path.join('/')}\``);
  const attrs: Record<string, string> = {};
  for (const [k, src] of Object.entries(e.element.attrs ?? {})) {
    if (k === 'id') return refuse('the id is given as `id`, not among the attributes');
    if (!NAME.test(k)) return refuse(`\`${k}\` is not an attribute's name`);
    const v = canonValue(src);
    if (!/^(".*"|\{[\s\S]*\})$/.test(v)) return refuse(`a value is written "text" or {expression}; \`${src}\` is neither`);
    attrs[k] = v;
  }
  // a video's sound effects are written before its picture's
  const n = unwiredEnd(p.el);
  const i = e.at ?? n;
  if (!Number.isInteger(i) || i < 0 || i > n) return refuse(`at is a place among \`${p.path.join('/')}\`'s ${n} children: 0 to ${n}`);
  const el: TsxEl = { id, tag, attrs, children: [] };
  return { ok: true, tree: withChildren(tree, p.path, (c) => [...c.slice(0, i), el, ...c.slice(i)]) };
}

function del(tree: TsxTree, names: string[]): AttrWritten {
  if (!names.length) return refuse('delete names the elements to delete');
  let t = tree;
  for (const name of names) {
    const f = findElement(t, name);
    if ('why' in f) return refuse(f);
    if (f.path.length === 1) return refuse(`\`${name}\` is the file's root: delete the composition instead`);
    if (isWired(f.parent, f.el))
      return refuse(`\`${f.path.join('/')}\` is a node of layer \`${f.path.at(-2)}\`: delete it with write_tsx_nodes, which unwires it`);
    t = withChildren(t, f.path.slice(0, -1), (c) => c.filter((x) => x.id !== f.el.id));
  }
  return { ok: true, tree: t };
}

function move(tree: TsxTree, e: Extract<TsxEdit, { edit: 'move' }>): AttrWritten {
  const f = findElement(tree, e.element);
  if ('why' in f) return refuse(f);
  if (f.path.length === 1) return refuse(`\`${e.element}\` is the file's root: it has nowhere to move`);
  if (isWired(f.parent, f.el)) return refuse(`\`${f.path.join('/')}\` is a node of layer \`${f.path.at(-2)}\`: its place is its wires (write_tsx_nodes)`);
  const to = findPlace(tree, e.to);
  if ('why' in to) return refuse(to);
  if (to.path.length >= f.path.length && f.path.every((id, k) => to.path[k] === id))
    return refuse(`\`${e.to}\` is \`${e.element}\` or inside it: an element cannot go inside itself`);
  if (to.el.tag === 'Layer') return refuse(`\`${to.path.join('/')}\` is a layer: its nodes are added with write_tsx_nodes`);
  if (to.el.tag === '{map}') return refuse(`\`${to.path.join('/')}\` is a list drawn item by item: it holds one element, its template`);
  const same = to.path.join('/') === f.path.slice(0, -1).join('/');
  if (!same && to.el.children.some((c) => c.id === f.el.id)) return refuse(`\`${f.el.id}\` is taken under \`${to.path.join('/')}\`: rename one first`);
  // out of where it is, then in at its place among the children left
  const out = withChildren(tree, f.path.slice(0, -1), (c) => c.filter((x) => x.id !== f.el.id));
  const left = unwiredEnd(at(out, to.path));
  const i = e.at ?? left;
  if (!Number.isInteger(i) || i < 0 || i > left) return refuse(`at is a place among \`${to.path.join('/')}\`'s ${left} other children: 0 to ${left}`);
  return { ok: true, tree: withChildren(out, to.path, (c) => [...c.slice(0, i), f.el, ...c.slice(i)]) };
}

/** A camera that follows the renamed layer, by its focus (`focusOn`, core/camera-focus.ts) or its position (`follow`,
 * core/camera-follow.ts), follows it under its new name: the cameras of its container, and of each container a group
 * of it is in (the engine finds the layer there). */
function cameraRefs(root: TsxEl[], path: string[], to: string): TsxEl[] {
  const from = path.at(-1)!;
  let out = root;
  for (let up = path.length - 1; up >= 0; up--) {
    const container = path.slice(0, up);
    const els = container.length ? at({ $tsx: 1, tops: [], form: 'value', root: out }, container).children : out;
    for (const c of els) {
      if (c.tag !== 'Camera') continue;
      for (const name of ['focusOn', 'follow'] as const) {
        if (c.attrs[name] === undefined) continue;
        const v = valueOf(c.attrs[name]);
        if (v.kind !== 'ref' || v.list || v.ids[0] !== from) continue;
        out = swapAt(out, [...container, c.id], (x) => ({ ...x, attrs: { ...x.attrs, [name]: sourceOf({ ...v, ids: [to] }) } }));
      }
    }
    if (up && at({ $tsx: 1, tops: [], form: 'value', root: out }, container).tag !== 'Group') break;
  }
  return out;
}

function rename(tree: TsxTree, e: Extract<TsxEdit, { edit: 'rename' }>): AttrWritten {
  const f = findElement(tree, e.element);
  if ('why' in f) return refuse(f);
  if (isWired(f.parent, f.el))
    return refuse(`\`${f.path.join('/')}\` is a node of layer \`${f.path.at(-2)}\`: rename it with write_tsx_nodes, which renames its wires too`);
  if (!ID.test(e.to)) return refuse(`\`${e.to}\` is not an id: a letter first, then letters, digits, - or _`);
  if (e.to === f.el.id) return refuse(`\`${e.element}\` is already \`${e.to}\``);
  const siblings = f.path.length === 1 ? tree.root : at(tree, f.path.slice(0, -1)).children;
  if (siblings.some((c) => c.id === e.to)) return refuse(`\`${e.to}\` is taken beside \`${f.el.id}\``);
  const root = cameraRefs(
    swapAt(tree.root, f.path, (x) => withId(x, e.to)),
    f.path,
    e.to,
  );
  // Only imported component arguments bind layout targets. Layer nodes have their own ref namespace.
  const imports = importedTags(tree);
  if (!imports.size) return { ok: true, tree: { ...tree, root } };
  let rewired = false;
  const follow = (el: TsxEl): TsxEl => {
    if (el.tag === 'Layer') return el;
    let attrs = el.attrs;
    if (imports.has(el.tag)) {
      for (const [key, src] of Object.entries(el.attrs)) {
        const v = valueOf(src);
        if (v.kind !== 'ref' || v.list || v.ids[0] !== f.el.id) continue;
        rewired = true;
        attrs = { ...attrs, [key]: sourceOf({ ...v, ids: [e.to] }) };
      }
    }
    return { ...el, attrs, children: el.children.map(follow) };
  };
  const next = { ...tree, root: root.map(follow) };
  if (rewired && ('why' in findElement(tree, f.el.id) || 'why' in findElement(next, e.to))) return refuse('a component reference needs a unique layout target');
  return { ok: true, tree: next };
}

/** One edit, taken (the new tree) or refused with why. */
export function editTree(tree: TsxTree, e: TsxEdit): AttrWritten {
  switch (e.edit) {
    case 'attr':
      return setAttr(tree, e.element, e.attr, e.value);
    case 'add':
      return add(tree, e);
    case 'delete':
      return del(tree, e.elements);
    case 'move':
      return move(tree, e);
    case 'rename':
      return rename(tree, e);
    default:
      return refuse(`\`${(e as { edit?: string }).edit}\` is not an edit: attr, add, delete, move or rename`);
  }
}
