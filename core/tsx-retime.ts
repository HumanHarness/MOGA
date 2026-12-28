// A value of a TSX file read on another clock (docs/decisions/tsx-format.md#versions, the 1.0 → 2.0 step): what was
// written for time τ + d is written for τ. Keyframes' `at` move d earlier and an expression's `t` reads `t + d`; a
// text, a colour or a number does not change. Pure, and with no parser: MOGA's expressions are a small subset of
// JavaScript (tsx-format.md, the language), read here token by token, so the web version runs it too.

import { framesSeconds } from './rate.ts';
import { timeOf, type TsxEl } from './tsx-tree.ts';
import { atWritten, framesOf, timeAt } from './tsx-values.ts';

/** One token of an expression: where it is in the source and what it is. */
type Token = { at: number; end: number; kind: 'id' | 'num' | 'str' | 'tpl' | 'punct' | 'space'; text: string };

/** The tokens of an expression; a template literal is one token (its `${…}` parts are retimed on their own). */
function tokens(src: string): Token[] | null {
  const out: Token[] = [];
  let i = 0;
  while (i < src.length) {
    const c = src[i]!;
    const start = i;
    if (/\s/.test(c)) {
      while (i < src.length && /\s/.test(src[i]!)) i++;
      out.push({ at: start, end: i, kind: 'space', text: src.slice(start, i) });
    } else if (/[A-Za-z_$]/.test(c)) {
      while (i < src.length && /[\w$]/.test(src[i]!)) i++;
      out.push({ at: start, end: i, kind: 'id', text: src.slice(start, i) });
    } else if (/\d/.test(c) || (c === '.' && /\d/.test(src[i + 1] ?? ''))) {
      while (i < src.length && /[\d.eE]/.test(src[i]!)) {
        if (/[eE]/.test(src[i]!) && /[+-]/.test(src[i + 1] ?? '')) i++;
        i++;
      }
      out.push({ at: start, end: i, kind: 'num', text: src.slice(start, i) });
    } else if (c === '"' || c === "'") {
      i++;
      while (i < src.length && src[i] !== c) i += src[i] === '\\' ? 2 : 1;
      if (i >= src.length) return null;
      i++;
      out.push({ at: start, end: i, kind: 'str', text: src.slice(start, i) });
    } else if (c === '`') {
      i++;
      let depth = 0;
      while (i < src.length) {
        if (src[i] === '\\') i += 2;
        else if (depth === 0 && src[i] === '`') break;
        else if (src[i] === '$' && src[i + 1] === '{') {
          depth += 1;
          i += 2;
        } else if (depth > 0 && src[i] === '{') {
          depth += 1;
          i += 1;
        } else if (depth > 0 && src[i] === '}') {
          depth -= 1;
          i += 1;
        } else i++;
      }
      if (i >= src.length) return null;
      i++;
      out.push({ at: start, end: i, kind: 'tpl', text: src.slice(start, i) });
    } else if (c === '/' && (src[i + 1] === '/' || src[i + 1] === '*')) {
      return null;
    } else {
      const two = src.slice(i, i + 3);
      const op = ['===', '!==', '**='].includes(two)
        ? two
        : (['=>', '<=', '>=', '==', '!=', '&&', '||', '??', '**', '?.'].find((o) => src.startsWith(o, i)) ?? c);
      i += op.length;
      out.push({ at: start, end: i, kind: 'punct', text: op });
    }
  }
  return out;
}

/** An attribute's source with its keyframes' times (`at`, a spring's `duration`) that are written in frames
 * (`{ at: "30f", … }`) written in seconds. */
export function keysInSeconds(src: string, fps: number): string {
  if (!src.startsWith('{') || !/\df["']/.test(src)) return src;
  const all = tokens(src);
  const ts = all?.filter((t) => t.kind !== 'space');
  if (!all || !ts) return src;
  for (const [k, t] of ts.entries()) {
    const n = t.kind === 'str' && /^["']([+-]?\d+)f["']$/.exec(t.text)?.[1];
    if (n && ts[k - 1]?.text === ':' && /^(["']?)(at|duration)\1$/.test(ts[k - 2]?.text ?? '') && /^[{,]$/.test(ts[k - 3]?.text ?? ''))
      t.text = String(framesSeconds(Number(n), fps));
  }
  return all.map((t) => t.text).join('');
}

/** An element and all it holds with every time written in frames of `fps` written in seconds: for a copy that goes
 * where the frames count in another rate. */
export function inSeconds(el: TsxEl, fps: number): TsxEl {
  const attrs = Object.fromEntries(Object.entries(el.attrs).map(([k, src]) => [k, keysInSeconds(src, fps)]));
  // a trim's start is a share of its path, never a time
  for (const k of ['start', 'duration'] as const) {
    const t = el.tag === 'Trim' ? undefined : timeOf(el, k, fps);
    if (typeof t === 'number') attrs[k] = `{${t}}`;
  }
  return { ...el, attrs, children: el.children.map((c) => inSeconds(c, fps)) };
}

const fmt = (n: number) => String(+n.toFixed(6));

/** Why an expression cannot be read on another clock here, or null when it can. */
const UNRETIMABLE = new Set(['valueAt', 'loopOut', 'loopIn']);

/** `src`, an expression (without its braces), written for τ where it was for τ + d: or why it cannot be. Its keyframes'
 * times written in frames need the `fps` they count in, and stay in frames where they still fall on one. */
export function earlierExpr(src: string, d: number, split = false, fps?: number): { src: string } | { why: string } {
  if (Math.abs(d) < 1e-9) return { src };
  const frames = fps === undefined ? undefined : framesOf(src, fps);
  const moved = (at: number) => JSON.stringify(atWritten(+(at - d).toFixed(6), frames));
  const ts = tokens(src);
  if (!ts) return { why: 'it is not an expression MOGA reads' };
  const sig = ts.map((t, k) => k).filter((k) => ts[k]!.kind !== 'space');
  const prev = (k: number) => {
    const p = sig.indexOf(k);
    return p > 0 ? ts[sig[p - 1]!] : undefined;
  };
  const next = (k: number) => {
    const p = sig.indexOf(k);
    return p >= 0 && p < sig.length - 1 ? ts[sig[p + 1]!] : undefined;
  };
  // which `(`… `)` lists are an arrow's parameters: their names are bound there, not read
  const params = new Set<number>();
  const stack: { k: number; c: string }[] = [];
  const close: Record<number, number> = {};
  for (const k of sig) {
    const tk = ts[k]!;
    if (tk.kind !== 'punct') continue;
    if ('([{'.includes(tk.text)) stack.push({ k, c: tk.text });
    else if (')]}'.includes(tk.text)) {
      const open = stack.pop();
      if (!open) return { why: 'its brackets do not match' };
      close[open.k] = k;
    }
  }
  if (stack.length) return { why: 'its brackets do not match' };
  for (const [o, c] of Object.entries(close)) {
    if (ts[+o]!.text === '(' && next(c)?.text === '=>') for (let k = +o; k <= c; k++) params.add(k);
  }
  // the brackets each token is in: an object literal's key is `name:` right after `{` or `,`
  const objectAt = (k: number) => {
    let depth = 0;
    for (let j = k - 1; j >= 0; j--) {
      const tk = ts[j]!;
      if (tk.kind !== 'punct') continue;
      if (')]}'.includes(tk.text)) depth++;
      else if ('([{'.includes(tk.text)) {
        if (depth === 0) return tk.text === '{';
        depth--;
      }
    }
    return false;
  };
  let out = '';
  for (const [k, tk] of ts.entries()) {
    let text = tk.text;
    if (split && tk.text === 'wiggle' && next(k)?.text === '(') return { why: 'wiggle reads the clock implicitly' };
    if (tk.kind === 'id' && UNRETIMABLE.has(tk.text) && next(k)?.text === '(') return { why: `\`${tk.text}\` reads its keyframes at another time` };
    const key = tk.kind === 'id' && next(k)?.text === ':' && ['{', ','].includes(prev(k)?.text ?? '') && objectAt(k);
    const framed = tk.kind === 'str' && fps !== undefined && prev(k)?.text === ':' ? timeAt(tk.text.slice(1, -1), fps) : null;
    if (framed !== null) {
      // a keyframe's time in frames: `{ at: "45f", value: … }`
      const name = prev(sig[sig.indexOf(k) - 1]!);
      if (name?.text === 'at' && objectAt(k)) text = moved(framed);
    } else if (tk.kind === 'num' && prev(k)?.text === ':') {
      // a keyframe's time: `{ at: 1.5, value: … }`
      const name = prev(sig[sig.indexOf(k) - 1]!);
      if (name?.text === 'at' && objectAt(k)) text = moved(Number(tk.text));
    } else if (tk.kind === 'id' && tk.text === 'at' && key) {
      const value = next(sig[sig.indexOf(k) + 1]!);
      if (
        value &&
        value.kind !== 'num' &&
        !(fps !== undefined && timeAt(value.text.slice(1, -1), fps) !== null) &&
        !(value.text === '-' && next(sig[sig.indexOf(k) + 2]!)?.kind === 'num')
      )
        return { why: "a keyframe's time is not a number" };
    } else if (tk.kind === 'punct' && tk.text === '-' && next(k)?.kind === 'num' && prev(k)?.text === ':') {
      const name = prev(sig[sig.indexOf(k) - 1]!);
      if (name?.text === 'at' && objectAt(k)) {
        const n = next(k)!;
        out += moved(-Number(n.text));
        // the number itself is written already
        ts[ts.indexOf(n)] = { ...n, text: '' };
        continue;
      }
    } else if (tk.kind === 'id' && tk.text === 't' && !params.has(k) && prev(k)?.text !== '.' && !key && next(k)?.text !== '=>') {
      text = `(t ${d < 0 ? '-' : '+'} ${split ? Math.abs(d) : fmt(Math.abs(d))})`;
    } else if (tk.kind === 'tpl') {
      // each `${…}` of a template is an expression of its own
      let r = '';
      let i = 0;
      const s = tk.text;
      while (i < s.length) {
        if (s[i] === '\\') {
          r += s.slice(i, i + 2);
          i += 2;
        } else if (s[i] === '$' && s[i + 1] === '{') {
          let depth = 1;
          let j = i + 2;
          while (j < s.length && depth) {
            if (s[j] === '{') depth++;
            else if (s[j] === '}') depth--;
            j++;
          }
          const inner = earlierExpr(s.slice(i + 2, j - 1), d, split, fps);
          if ('why' in inner) return inner;
          r += '${' + inner.src + '}';
          i = j;
        } else r += s[i++];
      }
      text = r;
    }
    out += text;
  }
  return { src: out };
}

/** An attribute's source (`"text"` or `{expression}`) written for τ where it was for τ + d, or why it cannot be. */
export function earlier(src: string, d: number, split = false, fps?: number): { src: string } | { why: string } {
  if (!src.startsWith('{')) return { src };
  const r = earlierExpr(src.slice(1, -1), d, split, fps);
  return 'why' in r ? r : { src: `{${r.src}}` };
}
