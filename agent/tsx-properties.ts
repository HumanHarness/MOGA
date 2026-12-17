// The editor matches oldText against the entire file. Only offer a replacement anchor when the
// parser's exact source (possibly widened to neighbouring attributes or keys) matches once.
import type { TsxLines } from '../core/tsx-tree.ts';

type Span = [name: string | number, start: number, end: number];
type Query = { attrs?: string[]; localAt?: number; detail?: string };
const LIMIT = 512;

export function propertyRows(src: string, rows: TsxLines[], q: Query, max: number): string {
  const bytes = new TextEncoder().encode(src);
  const decoder = new TextDecoder('utf-8', { ignoreBOM: true });
  const slice = (start: number, end: number) => decoder.decode(bytes.subarray(start, end));
  const unique = (text: string) => src.indexOf(text) === src.lastIndexOf(text);
  function anchor(spans: Span[], index: number) {
    const [, start, end] = spans[index]!;
    if (end - start > LIMIT) return { folded: true };
    const text = slice(start, end);
    if (unique(text)) return { oldText: text };
    // Stay inside the selected opening tag or array. Do not bring back a long neighbouring property.
    for (let n = 1; n <= 3; n++) {
      const left = spans[Math.max(index - n, 0)]![1];
      const right = spans[Math.min(index + n, spans.length - 1)]![2];
      const choices = [
        [left, end],
        [start, right],
        [left, right],
      ] as const;
      for (const [a, b] of choices) {
        if (b - a > LIMIT || b - a === end - start) continue;
        const more = slice(a, b);
        if (unique(more)) return { text, oldText: more };
      }
    }
    return { text, repeated: true };
  }
  const result = [
    '[Only oldText is unique in this file. Use it directly with edit and preserve surrounding text. Times are local seconds. For folded or repeated text read detail="full" by line.]',
  ];
  let size = result[0]!.length;
  for (const row of rows) {
    const attrs = row.attrBytes!;
    const element = row.path.slice(1).join('/') || row.path[0]!;
    const keys = new Map(row.keys);
    const names = q.attrs ?? attrs.map(([name]) => name).filter((name) => name !== 'id');
    for (const name of new Set(names)) {
      const i = attrs.findIndex(([k]) => k === name);
      const stops = keys.get(name);
      const prop = { element, attr: name, line: row.attrs[name]?.[0] };
      const details = () => {
        if (i < 0) return { missing: true };
        if (attrs.some(([k], j) => j !== i && k === name)) return { duplicate: true };
        if (!stops) return anchor(attrs, i);
        const count = stops.length;
        if (q.localAt === undefined && q.detail !== 'keyframes') return { keys: count };
        const at = q.localAt;
        const iAfter = at === undefined ? 0 : stops.findIndex(([t]) => t >= at);
        const exact = at !== undefined && iAfter >= 0 && stops[iAfter]![0] === at;
        const center = iAfter === -1 ? count : iAfter;
        const first = at === undefined ? 0 : Math.max(0, center - 2);
        const last = at === undefined ? Math.min(5, count) : Math.min(count, center + (exact ? 3 : 2));
        const nearby = stops.slice(first, last).map(([time, a, b]) => (b - a <= LIMIT ? slice(a, b) : { at: time, folded: true }));
        if (at === undefined) return { keys: count, nearby, ...(count > last ? { more: true } : {}) };
        if (!exact) return { keys: count, noKeyAt: at, nearby };
        const duplicate = stops.some(([t], j) => j !== center && t === at);
        return { keys: count, at, nearby, ...(duplicate ? { duplicate: true } : anchor(stops, center)) };
      };
      if (q.detail === 'keyframes' && !stops && !q.attrs) continue;
      const line = JSON.stringify({ ...prop, ...details() });
      if ((size += line.length + 1) > max - 100) {
        result.push('[More attributes omitted. Narrow elements or attrs.]');
        return result.join('\n');
      }
      result.push(line);
    }
  }
  return result.length > 1 ? result.join('\n') : '[No matching attributes]';
}
