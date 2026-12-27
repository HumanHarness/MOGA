// The code panel of a composition written in TSX (docs/decisions/nodes.md TB12): the file read only, each line
// coloured by what it is, a press on a line picking what that line writes (the shared pick, tsx-picked.ts), the pick
// showing its lines, and the lines a write changed flashed once. What each line writes comes from read_tsx's `lines`
// (ops/tsx-parse.ts tsxLines), worked out from the same parse as the tree. Pure.
import { isPicture, type TsxLines } from '../../core/tsx-tree.ts';
import type { TsxPick } from './tsx-pick.ts';

/** A run of one line's text and what it is, for its colour. */
export type Token = { text: string; kind: 'tag' | 'attr' | 'string' | 'number' | 'comment' | 'keyword' | 'plain' };

const KEYWORDS = new Set(['export', 'default', 'import', 'from', 'const', 'return', 'function', 'true', 'false', 'null']);

/** One line split into what it is: a tag's name, an attribute's, a string, a number, a comment, a keyword, the rest.
 * A block comment or string running over several lines is coloured line by line as far as the line shows it. */
export function tokens(line: string): Token[] {
  const out: Token[] = [];
  const push = (text: string, kind: Token['kind']) => {
    if (!text) return;
    const prev = out.at(-1);
    if (prev && prev.kind === kind) prev.text += text;
    else out.push({ text, kind });
  };
  let i = 0;
  while (i < line.length) {
    const rest = line.slice(i);
    let m: RegExpMatchArray | null;
    if ((m = rest.match(/^\/\/.*$/)) || (m = rest.match(/^\/\*.*?(\*\/|$)/)) || ((m = rest.match(/^\s*\*.*$/)) && i === 0 && /^\s*\*/.test(line))) {
      push(m[0], 'comment');
    } else if ((m = rest.match(/^<\/?([A-Za-z][\w.]*)/))) {
      push(m[0].slice(0, m[0].length - m[1]!.length), 'plain');
      push(m[1]!, 'tag');
    } else if ((m = rest.match(/^([A-Za-z_][\w-]*(?::[A-Za-z_][\w-]*)?)(?==)/))) {
      push(m[1]!, 'attr');
    } else if ((m = rest.match(/^(['"`])(?:\\.|(?!\1).)*\1?/))) {
      push(m[0], 'string');
    } else if ((m = rest.match(/^-?\d+(\.\d+)?(e-?\d+)?/i)) && !/[\w$]/.test(line[i - 1] ?? '')) {
      push(m[0], 'number');
    } else if ((m = rest.match(/^[A-Za-z_$][\w$]*/))) {
      push(m[0], KEYWORDS.has(m[0]) ? 'keyword' : 'plain');
    } else {
      push(line[i]!, 'plain');
      i += 1;
      continue;
    }
    i += m[0].length;
  }
  return out;
}

/** The innermost element written on line `n`: the one whose lines hold it and span the fewest. */
export function elementAt(lines: TsxLines[], n: number): TsxLines | null {
  let best: TsxLines | null = null;
  for (const l of lines)
    if (
      l.from <= n &&
      n <= l.to &&
      (!best || l.to - l.from < best.to - best.from || (l.path.length > best.path.length && l.to - l.from === best.to - best.from))
    )
      best = l;
  return best;
}

/** The kinds whose children a pick names as nodes: a layer, and a video or an image, which holds effects. */
const hasGraph = (tag: string) => tag === 'Layer' || isPicture({ tag });

/** What a press on line `n` picks: the layer the line is in (a `<Layer>`, a video or an image anywhere, or an element straight under the
 * composition) and, on a line of one of its nodes, that node. A line of the composition's own (its tag, an import)
 * picks nothing. */
export function lineToPick(lines: TsxLines[], n: number): TsxPick {
  const e = elementAt(lines, n);
  if (!e || e.path.length < 2) return { kind: 'none' };
  const tagOf = new Map(lines.map((l) => [l.path.join('/'), l.tag]));
  // the deepest of them on the path, else the element straight under the composition
  let at = 1;
  for (let i = 1; i < e.path.length; i++) if (hasGraph(tagOf.get(e.path.slice(0, i + 1).join('/')) ?? '')) at = i;
  const layer = e.path[at]!;
  return e.path.length > at + 1 ? { kind: 'node', layer, node: e.path[at + 1]! } : { kind: 'layer', layer };
}

/** The lines a pick shows: a layer's (several layers' span) or a node's, and for a wire the input's attribute on the node taking it. Empty
 * when the file has none of it. */
export function pickLines(lines: TsxLines[], pick: TsxPick): [number, number] | null {
  if (pick.kind === 'none') return null;
  const layerLines = (id: string) => lines.find((l) => l.path.length >= 2 && l.path.at(-1) === id && (hasGraph(l.tag) || l.path.length === 2));
  if (pick.kind === 'layers') {
    // several layers: the span from the first picked one to the last
    const found = pick.layers.map(layerLines).filter((l) => l !== undefined);
    if (!found.length) return null;
    return [Math.min(...found.map((l) => l.from)), Math.max(...found.map((l) => l.to))];
  }
  const layer = layerLines(pick.layer);
  if (!layer) return null;
  if (pick.kind === 'layer') return [layer.from, layer.to];
  const id = pick.kind === 'node' ? pick.node : pick.to;
  const node = lines.find((l) => l.path.length === layer.path.length + 1 && l.path.slice(0, -1).join('/') === layer.path.join('/') && l.path.at(-1) === id);
  if (!node) return null;
  if (pick.kind === 'node') return [node.from, node.to];
  return node.attrs[pick.port] ?? [node.from, node.to];
}

/** The lines of `after` that are not in `before` where they stand (a longest-common-subsequence of lines): what a
 * write changed, flashed once. 1-based. Long files compare only the middle that differs. */
export function changedLines(before: string, after: string): number[] {
  const a = before.split('\n');
  const b = after.split('\n');
  let head = 0;
  while (head < a.length && head < b.length && a[head] === b[head]) head++;
  let tail = 0;
  while (tail < a.length - head && tail < b.length - head && a[a.length - 1 - tail] === b[b.length - 1 - tail]) tail++;
  const x = a.slice(head, a.length - tail);
  const y = b.slice(head, b.length - tail);
  // the middle that differs is small for one write; past that, every line of it is said changed
  if (x.length * y.length > 4_000_000) return y.map((_, i) => head + i + 1);
  const dp: Uint32Array[] = Array.from({ length: x.length + 1 }, () => new Uint32Array(y.length + 1));
  for (let i = x.length - 1; i >= 0; i--)
    for (let j = y.length - 1; j >= 0; j--) dp[i]![j] = x[i] === y[j] ? dp[i + 1]![j + 1]! + 1 : Math.max(dp[i + 1]![j]!, dp[i]![j + 1]!);
  const out: number[] = [];
  let i = 0,
    j = 0;
  while (j < y.length) {
    if (i < x.length && x[i] === y[j]) {
      i++;
      j++;
    } else if (i < x.length && dp[i + 1]![j]! >= dp[i]![j + 1]!) i++;
    else out.push(head + 1 + j++);
  }
  return out;
}

/** The lines to flash as the file held goes from `before` to `after`: what changed, when it is the same file read or
 * written again with other text; nothing (null) when another file is opened, the file is closed, or it was not yet read. */
export function flashFor(before: { path: string | null; text: string | null }, after: { path: string | null; text: string | null }): number[] | null {
  if (before.path === null || before.path !== after.path || before.text === null || after.text === null || before.text === after.text) return null;
  return changedLines(before.text, after.text);
}
