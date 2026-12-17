// The same composition view for read and what a conversation carries automatically. Always address the
// original file. A summary is for locating an edit, never text to write back.
import { findElement } from '../core/tsx-attr.ts';
import { hasTime, isFolder, numberOf, windowOf } from '../core/tsx-time.ts';
import type { TsxEl, TsxLines, TsxTree } from '../core/tsx-tree.ts';
import { tsxReader } from '../core/tsx-reader.ts';
import { stopsOf } from '../core/tsx-values.ts';

type Selection = { elements?: string[]; track?: string; from?: number; to?: number };
type Row = { el: TsxEl; lines: TsxLines; time: string; include: boolean; matched: boolean };

/** At 1,024 characters in a single keyframe list the default view shows the timeline. Small animations still fit in one edit. */
export function denseTree(src: string, parsed?: TsxTree): TsxTree | undefined {
  if (src.length < 1024 || !/\bat["']?\s*:/.test(src)) return undefined;
  const dense = (el: TsxEl): boolean =>
    Object.values(el.attrs).some((v) => v.length >= 1024 && /^\{\s*\[/.test(v) && /\bat["']?\s*:/.test(v)) || el.children.some(dense);
  try {
    const tree = parsed ?? tsxReader().tree(src);
    return tree.root[0]?.tag === 'Composition' && tree.root.some(dense) ? tree : undefined;
  } catch {
    return undefined;
  }
}

function selection(src: string, q: Selection, tree = tsxReader().tree(src)): Row[] {
  const root = tree.root[0];
  if (root?.tag !== 'Composition') throw new Error('Expected a TSX composition. Read the source without filters.');
  const lines = tsxReader().lines(src);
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
  const track = q.track === undefined ? undefined : resolve(q.track);
  if (track && track.tag !== 'Track') throw new Error(`${q.track} is not a Track`);
  const rows: Row[] = [];
  const visit = (el: TsxEl, inside: boolean, onTrack: boolean, parentStart: number) => {
    const line = lines[rows.length]!;
    const w = windowOf(tree, hasTime(el) ? line.path : line.path.slice(0, -1));
    const start = 'why' in w ? parentStart : Math.max(parentStart, w.start);
    const time = 'why' in w ? '?' : `${+start.toFixed(6)}–${+w.end.toFixed(6)}s`;
    const matches = inside || selected.has(el);
    const here = onTrack || el === track;
    // When an expression determines the time, keep the candidate and mark its time unknown.
    const overlap = !range || 'why' in w || Math.max(from, frame(start)) < Math.min(to, frame(w.end));
    const matched =
      here && matches && overlap && !(range && (isFolder(el) || ['Note', 'Section', 'Marker'].includes(el.tag))) && (el !== root || selected.has(el));
    const row = { el, lines: line, time, matched, include: matched || (el === root && !range && !q.track && !selected.size) };
    rows.push(row);
    for (const child of el.children) {
      if (visit(child, matches, here, start)) row.include = true;
    }
    return row.include;
  };
  visit(root, !selected.size, !track, 0);
  return rows;
}

function summary({ el, lines, time }: Row): string {
  const attrs: string[] = [];
  for (const [name, value] of Object.entries(el.attrs)) {
    const keys = stopsOf(value);
    if (keys) attrs.push(`${name}=[${keys.length} keys]`);
    else if (value.length > 120) attrs.push(`${name}=…`);
    else attrs.push(`${name}=${value}`);
  }
  const where = lines.from === lines.to ? lines.from : `${lines.from}-${lines.to}`;
  return `${where} ${time} ${lines.path.slice(1).join('/') || el.id} <${el.tag} id="${el.id}"${attrs.length ? ' ' + attrs.join(' ') : ''}>`;
}

export function overview(src: string, q: Selection = {}, max = 12_000, tree?: TsxTree): string {
  const rows = selection(src, q, tree);
  const out = [
    '[Timeline summary. Line numbers and composition seconds. Layer x/y are centres. Never paste this summary. For exact text, read detail="full" with elements, track + from/to, or offset + limit. Find a single key with grep on its local at time.]',
  ];
  let size = out[0]!.length;
  if (!rows[0]?.include) return '[No matching elements]';
  for (const row of rows) {
    if (!row.include) continue;
    const text = summary(row);
    if ((size += text.length + 1) > max - 100) {
      out.push('[More elements omitted. Narrow by track, elements or from/to.]');
      break;
    }
    out.push(text);
  }
  return out.join('\n');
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
