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

/** `source` with each tuned value written over its own, or null when one of them cannot be set this way. */
export function tunedSource(source: string, editable: Editable[], over: Tune): string | null {
  const edits: { start: number; end: number; text: string }[] = [];
  for (const [id, props] of Object.entries(over))
    for (const [prop, value] of Object.entries(props)) {
      if (!PLACE.has(prop) || typeof value !== 'number' || !Number.isFinite(value)) return null;
      const v = prop === 'opacity' ? Math.min(1, Math.max(0, value)) : value;
      const keyed = new RegExp(`^${id.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}/${prop}/keys/\\d+/value$`);
      const spans = editable.filter((e) => e.path === `${id}/${prop}` || keyed.test(e.path));
      if (!spans.length || spans.some((e) => e.computed)) return null;
      for (const e of spans) edits.push({ start: e.start, end: e.end, text: literal(v) });
    }
  const bytes = new TextEncoder().encode(source);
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
