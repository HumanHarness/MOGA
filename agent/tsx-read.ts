// The same composition view for read and what a conversation carries automatically. Always address the
// original file. A summary is for locating an edit, never text to write back.
import { findElement } from '../core/tsx-attr.ts';
import { hasTime, isFolder, numberOf, windowOf } from '../core/tsx-time.ts';
import type { TsxEl, TsxLines, TsxTree } from '../core/tsx-tree.ts';
import { tsxReader } from '../core/tsx-reader.ts';
import { propertyRows } from './tsx-properties.ts';

type Selection = {
  elements?: string[];
  track?: string;
  from?: number;
  to?: number;
  detail?: 'overview' | 'graph' | 'properties' | 'keyframes';
  attrs?: string[];
  localAt?: number;
};
type Row = { el: TsxEl; lines: TsxLines; time: string; include: boolean; matched: boolean; selected: boolean; node: boolean };

/** Preserve numbered source for small, simple files. A graph or long payload opens folded. */
export function denseTree(src: string, parsed?: TsxTree, foldGraphs = false): TsxTree | undefined {
  if (src.length < 1024 && !(foldGraphs && src.includes('<Layer'))) return undefined;
  const dense = (el: TsxEl): boolean =>
    (foldGraphs && el.tag === 'Layer' && el.children.length > 0) || Object.values(el.attrs).some((v) => v.length >= 1024) || el.children.some(dense);
  try {
    const tree = parsed ?? tsxReader().tree(src);
    return tree.root[0]?.tag === 'Composition' && ((foldGraphs && src.length > 12_000) || tree.root.some(dense)) ? tree : undefined;
  } catch {
    return undefined;
  }
}

function focusedRows(root: TsxEl, selected: (el: TsxEl) => boolean) {
  const indices: number[] = [];
  let index = 0;
  function visit(el: TsxEl) {
    if (selected(el)) indices.push(index);
    index++;
    el.children.forEach(visit);
  }
  visit(root);
  return Uint32Array.from(indices);
}

const properties = (q: Selection) => q.detail === 'properties' || q.detail === 'keyframes' || q.attrs !== undefined || q.localAt !== undefined;

function selection(src: string, q: Selection, tree = tsxReader().tree(src)): Row[] {
  const root = tree.root[0];
  if (root?.tag !== 'Composition') throw new Error('Expected a TSX composition. Read the source without filters.');
  const fps = numberOf(root, 'fps') || 30;
  const frame = (s: number) => Math.round(s * fps);
  const range = q.from !== undefined || q.to !== undefined;
  for (const t of [q.from, q.to]) if (t !== undefined && (!Number.isFinite(t) || t < 0)) throw new Error('from and to are nonnegative seconds');
  const from = frame(q.from ?? 0),
    to = frame(q.to ?? Infinity);
  if (to <= from) throw new Error('Give a range of at least one frame, from inclusive to exclusive.');
  if (q.elements !== undefined && (!Array.isArray(q.elements) || !q.elements.length)) throw new Error('elements takes a nonempty list of ids');
  const resolve = (name: string) => {
    if (typeof name !== 'string' || !name) throw new Error('Give an id or a path of ids.');
    const f = findElement(tree, name);
    if ('why' in f) throw new Error(f.why);
    return f.el;
  };
  const selected = new Set(q.elements?.map(resolve));
  const discover = q.elements ? undefined : q.attrs;
  const picked = (el: TsxEl) => (discover ? el !== root && discover.every((name) => Object.hasOwn(el.attrs, name)) : selected.has(el));
  const lines = tsxReader().lines(src, properties(q) ? focusedRows(root, picked) : undefined);
  const track = q.track === undefined ? undefined : resolve(q.track);
  if (track && track.tag !== 'Track') throw new Error(`${q.track} is not a Track`);
  const rows: Row[] = [];
  const visit = (el: TsxEl, inside: boolean, onTrack: boolean, parentStart: number, layer?: string[]) => {
    const line = lines[rows.length]!;
    const w = windowOf(tree, layer ?? (hasTime(el) ? line.path : line.path.slice(0, -1)));
    const start = 'why' in w ? parentStart : Math.max(parentStart, w.start);
    const time = 'why' in w ? '?' : `${+start.toFixed(6)}–${+w.end.toFixed(6)}s`;
    const matches = inside || picked(el);
    const here = onTrack || el === track;
    // When an expression determines the time, keep the candidate and mark its time unknown.
    const overlap = !range || 'why' in w || Math.max(from, frame(start)) < Math.min(to, frame(w.end));
    const matched =
      here && matches && overlap && !(range && (isFolder(el) || ['Note', 'Section', 'Marker'].includes(el.tag))) && (el !== root || selected.has(el));
    const row = {
      el,
      lines: line,
      time,
      matched,
      selected: picked(el),
      node: !!layer,
      include: matched || (el === root && !range && !q.track && !selected.size),
    };
    rows.push(row);
    for (const child of el.children) {
      if (visit(child, matches, here, start, el.tag === 'Layer' ? line.path : layer)) row.include = true;
    }
    return row.include;
  };
  visit(root, !selected.size && !discover, !track, 0);
  return rows;
}

function summary({ el, lines, time }: Row, graph: boolean) {
  const where = lines.from === lines.to ? lines.from : `${lines.from}-${lines.to}`;
  const wires = graph
    ? ['in', 'of', 'map']
        .flatMap((k) => {
          const v = el.attrs[k];
          return v ? [` ${k}=${v.length <= 240 ? v : '…'}`] : [];
        })
        .join('')
    : '';
  const folded = !graph && el.tag === 'Layer' && el.children.length ? ` [${el.children.length} nodes]` : '';
  return `${where} ${time} ${lines.path.slice(1).join('/') || el.id} <${el.tag} id="${el.id}"${wires}>${folded}`;
}

export function overview(src: string, q: Selection = {}, max = 12_000, tree?: TsxTree): string {
  const exact = properties(q);
  if (exact) {
    if (!q.elements && (!q.attrs || (q.from === undefined && q.to === undefined)))
      throw new Error('Select elements or find properties by time, e.g. from:6, to:10, attrs:["x"]');
    if (q.attrs !== undefined && (!Array.isArray(q.attrs) || !q.attrs.length || q.attrs.some((k) => typeof k !== 'string' || !k)))
      throw new Error('attrs takes a nonempty list of attribute names');
    if (q.localAt !== undefined && !Number.isFinite(q.localAt)) throw new Error('localAt takes a time in seconds from the layer start');
  }
  const rows = selection(src, q, tree);
  if (!rows[0]?.include) return '[No matching elements]';
  if (exact)
    return propertyRows(
      src,
      rows.filter((r) => r.matched && r.selected),
      q,
      max,
    );
  const graph = q.detail === 'graph';
  const byTime = q.from !== undefined || q.to !== undefined;
  const initial = !graph && !byTime && !q.elements && !q.track;
  const header = graph
    ? '[Graph. Use elements with a node path and detail="properties" for values.]'
    : initial
      ? '[Timeline summary. Lines and composition seconds. Find by time with read {"from":6,"to":10}, optionally add "attrs":["opacity"] for editable matches. For known ids use elements + attrs, localAt for a key, graph for nodes, full for source. Never paste a summary.]'
      : '[Timeline summary. Lines and composition seconds. Use elements with detail="graph" for nodes, detail="properties" for values, attrs + localAt for a key, or detail="full" for source. Never paste a summary.]';
  // When nested branches crowd later clips out of the opening view, fold them first.
  // An explicit selection must always open the requested branch, including nested tracks.
  function render(fold: boolean): string {
    const out = [header];
    if (fold) out.push('[Children folded. Expand a group with elements or read a time range.]');
    let size = out.join('\n').length;
    for (const row of rows) {
      if (!row.include || (!graph && row.node && !row.selected)) continue;
      const depth = row.lines.path.length;
      if (fold && depth > 2) continue;
      const children = fold && depth === 2 && row.el.tag !== 'Layer' ? row.el.children.length : 0;
      const text = summary(row, graph) + (children ? ` [${children} ${children === 1 ? 'child' : 'children'}]` : '');
      if ((size += text.length + 1) > max - 100) {
        if (initial && !fold && rows.some((r) => !r.node && r.lines.path.length > 2)) return render(true);
        out.push('[More elements omitted. Narrow by track, elements or from/to.]');
        break;
      }
      out.push(text);
    }
    return out.join('\n');
  }
  return render(false);
}

/** Use the parser's byte spans to keep exact spelling, whitespace and same-line siblings separate.
 * Only return a whole group if all its children matched. A filtered group gives its matching children. */
export function excerpts(source: string, q: Selection): { line: number; column: number; text: string }[] {
  const rows = selection(source, q);
  const bytes = new TextEncoder().encode(source);
  const decoder = new TextDecoder();
  const result: { line: number; column: number; text: string }[] = [];
  let index = 0;
  const visit = (): boolean => {
    const { el, lines, matched } = rows[index++]!;
    const before = result.length;
    let whole = matched;
    for (const _ of el.children) if (!visit()) whole = false;
    if (whole) {
      result.splice(before);
      const [start, end] = lines.bytes;
      const lineStart = bytes.lastIndexOf(10, start - 1) + 1;
      const column = decoder.decode(bytes.subarray(lineStart, start)).length + 1;
      result.push({ line: lines.from, column, text: decoder.decode(bytes.subarray(start, end)) });
    }
    return whole;
  };
  visit();
  return result;
}
