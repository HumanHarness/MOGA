// A value in a composition written in TSX, as the tab column shows it and the timeline operations change it
// (docs/decisions/nodes.md TB7, the value kinds of §2; core/tsx-time.ts): read from its source text (core/tsx-tree.ts keeps every attribute as `"text"` or `{expression}`) into
// the kind its field edits, and written back as source. What is not one of the kinds below is shown as its source and
// edited as source. Keyframes are worked out here at the playhead (straight between them) until the engine answers a
// value at a time itself (engine.valueAt). Pure.

import type { TsxEl } from './tsx-tree.ts';

/** A keyframe as the file writes it: its time, its value, and the curve into it (a name such as `'out'` or a token,
 * or a cubic bezier's four numbers). */
export type Stop = { at: number; value: number | string | boolean; ease?: string | number[] };

const isEase = (e: unknown) => e === undefined || typeof e === 'string' || (Array.isArray(e) && e.length === 4 && e.every((n) => typeof n === 'number'));

export type Value =
  | { kind: 'number'; n: number }
  | { kind: 'switch'; on: boolean }
  | { kind: 'color'; color: string }
  | { kind: 'text'; text: string }
  /** keyframes: the value is the list; `numeric` when every value is a number (worked out at the playhead) */
  | { kind: 'keys'; stops: Stop[]; numeric: boolean }
  /** a wire: the nodes it names (in, of, map), drawn as chips and changed by linking */
  | { kind: 'ref'; ids: string[]; list: boolean }
  | { kind: 'source'; src: string };

const COLOR = /^(#[0-9a-f]{3,8}|rgba?\(.*\)|hsla?\(.*\))$/i;

/** A keyframe list written as a literal, or null when it is anything else. */
export function literalKeys(src: string): { at: number; value: unknown }[] | null {
  const inner = src.replace(/^\{\s*/, '').replace(/\s*\}$/, '');
  if (!inner.startsWith('[')) return null;
  const json = inner.replace(/"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|[A-Za-z_]\w*(?=\s*:)/g, (m) =>
    m.startsWith('"')
      ? m
      : m.startsWith("'")
        ? '"' + m.slice(1, -1).replace(/\\'|\\.|"/g, (ch) => (ch === "\\'" ? "'" : ch === '"' ? '\\"' : ch)) + '"'
        : JSON.stringify(m),
  );
  try {
    const v = JSON.parse(json) as unknown;
    if (!Array.isArray(v) || !v.length) return null;
    return v.every((k) => k && typeof k === 'object' && typeof k.at === 'number' && 'value' in k) ? v : null;
  } catch {
    return null;
  }
}

/** The keyframes the value editor can write without dropping handles, spring parameters or vector coordinates. */
export function stopsOf(src: string): Stop[] | null {
  const keys = literalKeys(src);
  if (!keys) return null;
  return keys.every(
    (s): s is Stop =>
      (typeof s.value === 'number' || typeof s.value === 'string' || typeof s.value === 'boolean') &&
      isEase('ease' in s ? s.ease : undefined) &&
      Object.keys(s).every((k) => k === 'at' || k === 'value' || k === 'ease'),
  )
    ? keys
    : null;
}

const textValue = (text: string): Value => (COLOR.test(text) ? { kind: 'color', color: text } : { kind: 'text', text });

export function valueOf(src: string): Value {
  // a JSX string is read as written, without escapes (the engine's parser and every JSX compiler do the same)
  if (src.startsWith('"')) return textValue(src.slice(1, -1));
  const inner = src.replace(/^\{/, '').replace(/\}$/, '').trim();
  // a text JSX cannot hold as written ({"a \"b\""}, textSource)
  if (/^"(?:[^"\\\n]|\\.)*"$/.test(inner)) return textValue(JSON.parse(inner) as string);
  if (/^-?(\d+\.?\d*|\.\d+)(e-?\d+)?$/i.test(inner)) return { kind: 'number', n: Number(inner) };
  if (inner === 'true' || inner === 'false') return { kind: 'switch', on: inner === 'true' };
  const refs = [...inner.matchAll(/ref\(\s*['"]([^'"]+)['"]\s*\)/g)].map((m) => m[1]!);
  if (refs.length && /^(\[\s*)?(ref\(\s*['"][^'"]+['"]\s*\)\s*,?\s*)+\]?$/.test(inner)) return { kind: 'ref', ids: refs, list: inner.startsWith('[') };
  const stops = stopsOf(src);
  if (stops) return { kind: 'keys', stops, numeric: stops.every((s) => typeof s.value === 'number') };
  return { kind: 'source', src };
}

// A layer id can be authored as a literal or drawn in the composition graph as ref("id").
export function layerRef(src: string | undefined): string | undefined {
  if (src === undefined) return;
  const value = valueOf(src);
  if (value.kind === 'text') return value.text;
  if (value.kind === 'ref' && !value.list && value.ids.length === 1) return value.ids[0];
}

const quoteStop = (s: string) => "'" + JSON.stringify(s).slice(1, -1).replace(/'/g, "\\'") + "'";
const easeSource = (e: Stop['ease'], number: (n: number) => number) =>
  e === undefined ? '' : Array.isArray(e) ? `, ease: [${e.map(number).join(', ')}]` : `, ease: '${e.replace(/'/g, "\\'")}'`;

/** A text as an attribute's source: "words" when JSX reads it as written, else {"…"} as a JavaScript string. A JSX
 * string has no escapes: it ends at the first quote, a backslash stays one, and a compiler reads &amp; as &. */
export const textSource = (s: string) => (/["\\&\r\n]/.test(s) ? `{${JSON.stringify(s)}}` : `"${s}"`);

/** A value of a kind written back as source text. */
export function sourceOf(v: Value, exact = false): string {
  const number = (n: number) => (exact ? n : +n.toFixed(6));
  switch (v.kind) {
    case 'number':
      return `{${number(v.n)}}`;
    case 'switch':
      return `{${v.on}}`;
    case 'color':
      return textSource(v.color);
    case 'text':
      return textSource(v.text);
    case 'keys':
      return `{[${v.stops
        .map(
          (s) =>
            `{ at: ${s.at}, value: ${typeof s.value === 'number' ? number(s.value) : typeof s.value === 'boolean' ? s.value : quoteStop(s.value)}${easeSource(s.ease, number)} }`,
        )
        .join(', ')}]}`;
    case 'ref':
      return !v.list ? `{ref('${v.ids[0]}')}` : `{[${v.ids.map((id) => `ref('${id}')`).join(', ')}]}`;
    case 'source':
      return v.src;
  }
}

/** Numeric keyframes at time t: held before the first and after the last, straight between except for explicit holds. */
export function valueAt(stops: Stop[], t: number): number {
  const s = [...stops].sort((a, b) => a.at - b.at) as { at: number; value: number; ease?: Stop['ease'] }[];
  if (t <= s[0]!.at) return s[0]!.value;
  for (let i = 1; i < s.length; i++) {
    const a = s[i - 1]!;
    const b = s[i]!;
    if (t < b.at && b.ease === 'hold') return a.value;
    if (t <= b.at) return b.at === a.at ? b.value : a.value + ((b.value - a.value) * (t - a.at)) / (b.at - a.at);
  }
  return s[s.length - 1]!.value;
}

/** Times are the same keyframe within half a frame at 120 fps. */
const SAME = 1 / 240;

/** The keyframes with one at t set to value (made, or the one there changed), in time order. */
export function keyAt(stops: Stop[], t: number, value: Stop['value']): Stop[] {
  const at = t;
  const i = stops.findIndex((s) => Math.abs(s.at - at) < SAME);
  const next = i >= 0 ? stops.map((s, j) => (j === i ? { ...s, value } : s)) : [...stops, { at, value }];
  return next.sort((a, b) => a.at - b.at);
}

/** Whether a keyframe stands at t. */
export const keyedAt = (stops: Stop[], t: number) => stops.some((s) => Math.abs(s.at - t) < SAME);

/** The project media files a TSX tree's text values name (`media/…`, a leading slash dropped), whether or not they exist. */
export function mediaNamed(els: TsxEl[]): string[] {
  const out = new Set<string>();
  const walk = (es: TsxEl[]) => {
    for (const e of es) {
      for (const src of Object.values(e.attrs)) {
        const v = valueOf(src);
        if (v.kind !== 'text' || v.text.includes('://') || v.text.includes('..')) continue;
        const m = v.text.replace(/^\//, '');
        if (m.startsWith('media/')) out.add(m);
      }
      walk(e.children);
    }
  };
  walk(els);
  return [...out];
}

/** What people call an element or a track (`displayName`, any text written as a string), '' when it has none. */
export function displayNameOf(el: TsxEl): string {
  const v = el.attrs.displayName === undefined ? null : valueOf(el.attrs.displayName);
  return v?.kind === 'text' ? v.text : v?.kind === 'color' ? v.color : '';
}
