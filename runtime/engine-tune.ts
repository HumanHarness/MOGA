// A value tuned in the Studio, set in the engine's source in place (runtime/engine-stage.ts): the source the converter
// wrote is edited at the spans the engine reports as editable (`moga-gpu --check`'s `editable`), and compiled again in
// the page, in milliseconds instead of a conversion's second. Only where that is exactly what the stage draws: a
// number for one of an element's placing props, which the converter writes as the value itself (engine/convert.ts
// `place`), fixed or keyed (every key set to it, so it stands at every time, as runtime/props.ts draws a tune).
// Anything else answers null, and the page converts the composition again with the tune.

/** A span of the source the engine can edit, in UTF-8 bytes; `computed` when it is an expression. */
export type Editable = { path: string; start: number; end: number; computed?: boolean };
type Tune = Record<string, Record<string, unknown>>;

/** The props whose value the converter writes unchanged as the attribute of the same name. */
const PLACE = new Set(['x', 'y', 'rotate', 'scale', 'opacity', 'z', 'blur']);

const literal = (v: number) => String(Math.round(v * 1e6) / 1e6);
const QUOTE = new Set([0x22, 0x27]);

/** The text a value is written as over a span whose first byte is `first`: a number over a number, a string over a
 * quoted string; null for anything else. */
function literalFor(value: unknown, prop: string, first: number | undefined): string | null {
  if (typeof value === 'number' && Number.isFinite(value) && first !== undefined && !QUOTE.has(first))
    return literal(prop === 'opacity' ? Math.min(1, Math.max(0, value)) : value);
  if (typeof value === 'string' && first !== undefined && QUOTE.has(first)) return JSON.stringify(value);
  return null;
}

/** `source` with each tuned value written over its own, or null when one of them cannot be set this way. `asWritten`:
 * the source is a TSX composition as written, not the converter's, so any number or string the engine reports as a
 * literal is set in place, whatever its attribute. */
export function tunedSource(source: string, editable: Editable[], over: Tune, asWritten = false): string | null {
  const bytes = new TextEncoder().encode(source);
  const edits: { start: number; end: number; text: string }[] = [];
  for (const [id, props] of Object.entries(over))
    for (const [prop, value] of Object.entries(props)) {
      if (!asWritten && !PLACE.has(prop)) return null;
      // A key edit names its original moment. Match all moments before changing any,
      // and defer insertions and reordering to the tree editor.
      if (value && typeof value === 'object' && 'key' in value) {
        const changes = Array.isArray(value.key) ? value.key : [value.key];
        const prefix = id + '/' + prop + '/keys/';
        const moments = editable.filter((e) => e.path.startsWith(prefix) && e.path.endsWith('/at'));
        if (!moments.length || moments.some((e) => e.computed)) return null;
        const decoder = new TextDecoder();
        const times = moments.map((e) => Number(decoder.decode(bytes.subarray(e.start, e.end))));
        if (!times.every(Number.isFinite)) return null;
        const next = times.slice();
        for (const change of changes) {
          if (!change || change.copy || change.insert || typeof change.at !== 'number') return null;
          const index = times.findIndex((t) => Math.abs(t - change.at) < 1e-6);
          if (index < 0) return null;
          const moment = moments[index]!;
          if (change.to !== undefined) {
            if (!Number.isFinite(change.to) || change.to < 0) return null;
            next[index] = change.to;
            edits.push({ ...moment, text: literal(change.to) });
          }
          if (change.value !== undefined) {
            const path = moment.path.slice(0, -2) + 'value';
            const target = editable.find((e) => e.path === path);
            if (!target || target.computed) return null;
            const text = literalFor(change.value, prop, bytes[target.start]);
            if (text === null) return null;
            edits.push({ ...target, text });
          }
        }
        if (next.some((t, i) => i > 0 && t <= next[i - 1]!)) return null;
        continue;
      }
      const keyed = new RegExp(`^${id.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}/${prop}/keys/\\d+/value$`);
      const spans = editable.filter((e) => e.path === `${id}/${prop}` || keyed.test(e.path));
      if (!spans.length || spans.some((e) => e.computed)) return null;
      for (const e of spans) {
        const text = literalFor(value, prop, bytes[e.start]);
        if (text === null) return null;
        edits.push({ start: e.start, end: e.end, text });
      }
    }
  const parts: Uint8Array[] = [];
  let at = bytes.length;
  for (const e of edits.sort((a, b) => b.start - a.start)) {
    if (e.end > at) return null;
    parts.unshift(new TextEncoder().encode(e.text), bytes.subarray(e.end, at));
    at = e.start;
  }
  parts.unshift(bytes.subarray(0, at));
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let k = 0;
  for (const p of parts) out.set(p, (k += p.length) - p.length);
  return new TextDecoder().decode(out);
}
