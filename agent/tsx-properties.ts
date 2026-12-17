// The editor matches oldText against the entire file. Only offer a replacement anchor when the
// parser's exact source (possibly widened to neighbouring attributes or keys) matches once.
import type { TsxLines } from '../core/tsx-tree.ts';

type Span = [name: string | number, start: number, end: number];
type Query = { attrs?: string[]; localAt?: number; detail?: string; from?: number; to?: number };
type Range = { start: number; end: number };
type Property = { attr: string; line?: number; range?: Range; [field: string]: unknown };
const LIMIT = 512;

export function propertyRows(src: string, rows: { lines: TsxLines; time: string }[], q: Query, max: number): string {
  const bytes = new TextEncoder().encode(src);
  const decoder = new TextDecoder('utf-8', { ignoreBOM: true });
  const slice = (start: number, end: number) => decoder.decode(bytes.subarray(start, end));
  const unique = (text: string) => src.indexOf(text) === src.lastIndexOf(text);
  function anchor(spans: Span[], index: number) {
    const [, start, end] = spans[index]!;
    if (end - start > LIMIT) return { folded: true };
    const text = slice(start, end);
    if (unique(text)) return { range: { start, end } };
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
        if (unique(more)) return { text, range: { start: a, end: b } };
      }
    }
    return { text, repeated: true };
  }
  const result = [
    '[Only oldText is unique in this file. Use it directly with edit and preserve surrounding text. Times are local seconds. For folded or repeated text read detail="full" by line.]',
  ];
  let size = result[0]!.length;
  for (const { lines: row, time } of rows) {
    const properties: Property[] = [];
    const attrs = row.attrBytes!;
    const element = row.path.slice(1).join('/') || row.path[0]!;
    const keys = new Map(row.keys);
    const names = q.attrs ?? attrs.map(([name]) => name).filter((name) => name !== 'id');
    for (const name of new Set(names)) {
      const i = attrs.findIndex(([k]) => k === name);
      const stops = keys.get(name);
      const prop = { attr: name, line: row.attrs[name]?.[0] };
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
        if (duplicate) return { keys: count, at, nearby, duplicate: true };
        const key = anchor(stops, center);
        // Two layers can have the same short curve. Its enclosing attribute may identify the layer.
        const whole = key.repeated && anchor(attrs, i);
        return { keys: count, at, nearby, ...(whole && whole.range ? { range: whole.range } : key) };
      };
      if (q.detail === 'keyframes' && !stops && !q.attrs) continue;
      properties.push({ ...prop, ...details() });
    }
    const location = { element, ...(q.from !== undefined || q.to !== undefined ? { time } : {}) };
    for (const group of groupProperties(properties)) {
      const { range, fields } = group;
      const info = fields.length === 1 ? fields[0] : { properties: fields, editTogether: true };
      const edit = range && (range.end - range.start <= LIMIT ? { oldText: slice(range.start, range.end) } : { folded: true });
      const line = JSON.stringify({ ...location, ...info, ...edit });
      if ((size += line.length + 1) > max - 100) {
        result.push('[More attributes omitted. Narrow elements or attrs.]');
        return result.join('\n');
      }
      result.push(line);
    }
  }
  return result.length > 1 ? result.join('\n') : '[No matching attributes]';
}

// edit applies replacements in order. Changing one overlapping quote would invalidate the next.
// Coalesce transitive overlaps within an opening tag, keeping the requested order for independent edits.
function groupProperties(properties: Property[]) {
  type Group = { index: number; range?: Range; fields: Property[] };
  const groups: Group[] = [];
  const ordered = properties.map((property, index) => ({ property, index }));
  ordered.sort((a, b) => (a.property.range?.start ?? Infinity) - (b.property.range?.start ?? Infinity));
  for (const { property, index } of ordered) {
    const { range, ...fields } = property;
    const prev = groups.at(-1);
    if (range && prev?.range && range.start < prev.range.end) {
      prev.range.end = Math.max(prev.range.end, range.end);
      prev.fields.push(fields);
      prev.index = Math.min(index, prev.index);
    } else groups.push({ index, range, fields: [fields] });
  }
  return groups.sort((a, b) => a.index - b.index);
}
