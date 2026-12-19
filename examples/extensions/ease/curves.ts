// A speed curve, and putting it on the keyframes a file already has. Only `ease` (or the `spring` it stands for) of a key
// is touched: the times, the values and every other character stay as the person wrote them.
export type Bez = [number, number, number, number];

/** The pieces of a list or an object between its outermost commas; null when its brackets or quotes do not close. */
function pieces(text: string): string[] | null {
  const out: string[] = [];
  let [from, deep, quote] = [0, 0, ''];
  for (let k = 0; k < text.length; k++) {
    const c = text[k]!;
    if (quote) {
      if (c === '\\') k++;
      else if (c === quote) quote = '';
    } else if (c === '"' || c === "'" || c === '`') quote = c;
    else if ('[{('.includes(c)) deep++;
    else if (']})'.includes(c)) deep--;
    else if (c === ',' && deep === 0) {
      out.push(text.slice(from, k));
      from = k + 1;
    }
    if (deep < 0) return null;
  }
  if (deep || quote) return null;
  return text.slice(from).trim() ? [...out, text.slice(from)] : out;
}
const within = (text: string, open: string, close: string) => {
  const t = text.trim();
  return t.startsWith(open) && t.endsWith(close) ? t.slice(1, -1) : null;
};

type Field = { name: string; text: string };
type Stop = { at: number; fields: Field[] };
/** The keyframes of an attribute as the file writes it, or null when it holds none this can ease: one value, an expression,
 * a comment in the list, or values that only jump (text, on and off). */
export function stops(source: string | undefined): Stop[] | null {
  const list = within(within(source ?? '', '{', '}') ?? '', '[', ']');
  if (list === null || /\/[/*]/.test(list)) return null;
  const out: Stop[] = [];
  for (const item of pieces(list) ?? []) {
    const inner = within(item, '{', '}');
    const fields = (inner === null ? null : pieces(inner))?.map((f) => ({ name: /^\s*(\w+)\s*:/.exec(f)?.[1] ?? '', text: f.trim() }));
    const get = (name: string) => fields?.find((f) => f.name === name)?.text.replace(/^\w+\s*:\s*/, '');
    const at = Number(get('at') ?? NaN);
    const value = get('value') ?? '';
    if (!fields || fields.some((f) => !f.name) || !Number.isFinite(at) || !/^(-?[\d.]+$|\[|["']#)/.test(value)) return null;
    out.push({ at, fields });
  }
  // the engine takes them in any order, and a segment is between neighbours in time
  return out.length > 1 && out.every((s, k) => k === 0 || s.at > out[k - 1]!.at) ? out : null;
}
const has = (s: Stop, ...names: string[]) => s.fields.some((f) => names.includes(f.name));
/** The segments it may ease, by the number of the key each ends at. One held, or timed with handles, is the person's. */
export const segments = (all: Stop[]) =>
  all.flatMap((s, k) => {
    const own = s.fields.some((f) => /^ease\s*:\s*["'](hold|bezier)["']$/.test(f.text));
    return k === 0 || own || has(s, 'in', 'handles') || has(all[k - 1]!, 'out', 'handles') ? [] : [k];
  });

export const written = (b: Bez) => `[${b.map((n) => Number(n.toFixed(3))).join(', ')}]`;
/** The attribute with this curve on the segment that ends at key `only`, or on every one it may ease. */
export function eased(source: string, curve: Bez, only?: number): string | null {
  const all = stops(source);
  if (!all) return null;
  const which = segments(all).filter((k) => only === undefined || k === only);
  if (!which.length) return null;
  const text = all.map((s, k) => {
    const fields = which.includes(k)
      ? [...s.fields.filter((f) => f.name !== 'ease' && f.name !== 'spring').map((f) => f.text), `ease: ${written(curve)}`]
      : s.fields.map((f) => f.text);
    return `{ ${fields.join(', ')} }`;
  });
  return `{[${text.join(', ')}]}`;
}
/** The curve a segment has, when it is four numbers. */
export function curveOf(s: Stop | undefined): Bez | null {
  const four = /^ease\s*:\s*\[([^\]]*)\]$/
    .exec(s?.fields.find((f) => f.name === 'ease')?.text ?? '')?.[1]
    ?.split(',')
    .map(Number);
  return four?.length === 4 && four.every(Number.isFinite) ? (four as Bez) : null;
}

/** How far along it is, at the share u of the time. */
export function progress([x1, y1, x2, y2]: Bez, u: number): number {
  const on = (a: number, b: number, s: number) => 3 * a * s * (1 - s) ** 2 + 3 * b * s * s * (1 - s) + s ** 3;
  let [lo, hi] = [0, 1];
  for (let k = 0; k < 24; k++) {
    const mid = (lo + hi) / 2;
    if (on(x1, x2, mid) < u) lo = mid;
    else hi = mid;
  }
  return on(y1, y2, (lo + hi) / 2);
}
