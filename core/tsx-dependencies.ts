import { layerRef } from './tsx-values.ts';
import { importedTags, isWired } from './tsx-tree.ts';
import { refsOf, isNote } from './node-edits.ts';
import type { TsxTree, TsxEl } from './tsx-tree.ts';

type Endpoint = { layer: string; path: string; attr: string };
export type Dependency = { from: Endpoint; to: Endpoint; kind: 'draw' | 'layout' | 'prop' | 'link' };

/** An expression's tokens, comments left out; a template string's are those of what it works out. */
function tokensOf(src: string): string[] {
  return Array.from(src.matchAll(/\/\/[^\n]*|\/\*[\s\S]*?\*\/|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|`(?:\\.|[^`\\])*`|[\w$]+|[^\s]/g), (m) => m[0]).flatMap((t) =>
    t.startsWith('//') || t.startsWith('/*')
      ? []
      : t.startsWith('`')
        ? Array.from(t.matchAll(/\$\{((?:[^{}]|\{[^{}]*\})*)\}/g), (m) => m[1]!).flatMap((code) => [';', ...tokensOf(code)])
        : [t],
  );
}

// Read the expression tokens, including quoted arguments but excluding comments and string contents.
export function reads(src: string) {
  if (!src.trim().startsWith('{')) return [];
  const tokens = tokensOf(src);
  const literal = (t?: string) => (t && /^(['"])[^\\]*\1$/.test(t) ? t.slice(1, -1) : undefined);
  return tokens.flatMap((call, i) => {
    if (!['ref', 'prop', 'size', 'positionOf', 'depthOf', 'spanOf'].includes(call) || tokens[i - 1] === '.' || tokens[i + 1] !== '(') return [];
    const id = literal(tokens[i + 2]);
    if (!id) return [];
    const attr = call === 'prop' && tokens[i + 3] === ',' ? literal(tokens[i + 4]) : tokens[i + 4] === '.' ? tokens[i + 5] : undefined;
    return [{ id, call, attr: attr ?? call }];
  });
}

type Asked = { attr: string; reads: { id: string; call: string; attr: string }[] };
/** What each element's attributes name, read from their source once: an edit leaves the elements it does not change the
 * same objects (core/tree-share.ts), and reading every expression of the film again was most of this (#1834). */
const asked = new WeakMap<TsxEl, Asked[]>();
function askedBy(node: TsxEl): Asked[] {
  let v = asked.get(node);
  if (!v) {
    v = Object.entries(node.attrs).flatMap(([attr, src]) => {
      const parent = attr === 'parent' ? layerRef(src) : undefined;
      const direct = parent ? [parent] : ['matte', 'to'].includes(attr) ? refsOf(src) : undefined;
      const found = direct ? direct.map((id) => ({ id, call: 'link', attr })) : reads(src);
      return found.length ? [{ attr, reads: found }] : [];
    });
    asked.set(node, v);
  }
  return v;
}

export function dependencies(tree: TsxTree) {
  type Place = { layer: string; path: string; local?: string };
  const index = new Map<string, Place[]>();
  const all = new Map<TsxEl, Place>();
  const visit = (node: TsxEl, path: string, owner?: string, local?: string) => {
    if (isNote(node)) return;
    const layer = owner ?? (node.tag === 'Group' || node.tag === 'Track' ? undefined : node.id);
    if (layer) {
      const place = { layer, path, local };
      all.set(node, place);
      index.set(node.id, [...(index.get(node.id) ?? []), place]);
    }
    for (const c of node.children) visit(c, path + '/' + c.id, layer, isWired(node.tag, c) ? path : local);
  };
  const root = tree.root[0];
  for (const node of root?.children ?? []) visit(node, root!.id + '/' + node.id);
  const wires = new Map<string, Dependency>();
  const diagnostics = new Set<string>();
  for (const [node, to] of all)
    for (const { attr, reads } of askedBy(node)) {
      const draw = ['in', 'of', 'map'].includes(attr);
      for (const r of reads) {
        const candidates = index.get(r.id) ?? [];
        const local = candidates.filter((x) => x.local && x.local === to.local);
        // a picture's first effect takes the video or the image that holds it
        const own = local.length ? [] : candidates.filter((x) => x.path === to.local);
        const found = local.length ? local : own.length ? own : candidates.filter((x) => !x.local);
        if (found.length !== 1) {
          diagnostics.add(to.path + '.' + attr + ' → ' + r.id + ' (' + found.length + ')');
          continue;
        }
        const from = found[0]!;
        const edge: Dependency = {
          from: { layer: from.layer, path: from.path, attr: r.attr },
          to: { layer: to.layer, path: to.path, attr },
          kind: r.call === 'prop' ? 'prop' : r.call === 'link' ? 'link' : draw ? 'draw' : 'layout',
        };
        wires.set(JSON.stringify(edge), edge);
      }
    }
  return { edges: [...wires.values()], diagnostics: [...diagnostics] };
}

/** The layers of a composition: its root's elements, a `<Group>` (a timeline folder) or a `<Track>` opened, since the
 * graph shows data, not folders. */
export function compLayers(tree: TsxTree): TsxEl[] {
  const open = (els: TsxEl[]): TsxEl[] => els.flatMap((e) => (e.tag === 'Group' || e.tag === 'Track' ? open(e.children) : isNote(e) ? [] : [e]));
  return open(tree.root[0]?.children ?? []);
}

/** Existing layout arguments can be rebound to a unique caller element. Skip local node ids,
 * the reader itself and layers already depending on it. */
export function layoutTargets(tree: TsxTree, reader: string, attr: string) {
  if (['parent', 'matte', 'to', 'in', 'of', 'map'].includes(attr)) return [];
  const layers = compLayers(tree);
  const tag = layers.find((l) => l.id === reader)?.tag;
  if (!tag || !importedTags(tree).has(tag)) return [];
  const wires = dependencies(tree).edges;
  const blocked = new Set([reader]);
  for (const id of blocked) for (const w of wires) if (w.from.layer === id) blocked.add(w.to.layer);
  const ids = new Map<string, string | null>();
  const add = (el: TsxEl, owner: string) => {
    ids.set(el.id, ids.has(el.id) ? null : owner);
    for (const c of el.children) if (!isWired(el.tag, c)) add(c, owner);
  };
  for (const layer of layers) add(layer, layer.id);
  return [...ids].flatMap(([value, owner]) =>
    owner && !blocked.has(owner) && /^[a-zA-Z_][\w-]*$/.test(value) ? [{ value, title: value === owner ? value : owner + ' / ' + value }] : [],
  );
}
