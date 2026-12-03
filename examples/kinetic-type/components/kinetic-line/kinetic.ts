// Shared by the kinetic type components (kinetic-line, type-writer, decode-text, word-swap, keyword-captions): each
// folder keeps its own copy so it builds alone, and scripts/official-package.ts refuses to pack when the copies differ.
// Everything here is pure: a frame is drawn from t, props and ctx alone.

/** What renderAt's ctx gives a component (runtime/runtime.ts componentCtx). */
export type Ctx = {
  ease: (ease: unknown, s: number, dur?: number) => number;
  token: (name: string) => string;
  width: number;
  height: number;
  /** Seconds the element is on screen. */
  duration: number;
  fps: number;
  /** The frame number inside the element. */
  frame: number;
  theme: 'light' | 'dark';
};

// The curves every part uses, so the five read as one family (the same family as @moga/motion).
/** A unit rising or arriving: a quick start and a long, soft landing (quartic out). */
export const REVEAL = { curve: 'out(4)', dur: 0.8 };
/** A secondary part arriving: gentler and shorter. */
export const ARRIVE = { curve: 'out(3)', dur: 0.6 };
/** Opacity in: quick at first, easing off. */
export const FADE = { curve: 'out(2)', dur: 0.45 };
/** Leaving: accelerates away, about half as long as arriving. */
export const LEAVE = { curve: 'in(3)', dur: 0.38 };
/** A hit: almost all of the move in the first frames (exponential out), for something that lands hard. */
export const HIT = { curve: 'outExpo', dur: 0.32 };
/** A slow cinematic settle, for letter spacing closing in. */
export const DRIFT = { curve: 'out(3)', dur: 2 };
/** A unit popping in: M3 Expressive's fast spatial spring, which swings a little past. */
export const POP = '{md.sys.motion.spring.expressive.spatial.fast}';
/** A part that settles into place with a little give. */
export const SETTLE = '{md.sys.motion.spring.expressive.spatial.default}';

export const clamp = (v: number, a = 0, b = 1) => Math.min(b, Math.max(a, v));
export const mix = (a: number, b: number, k: number) => a + (b - a) * k;

const CJK = '぀-ヿ㐀-鿿가-힯＀-￯';
const CJK_RE = new RegExp(`[${CJK}]`);
const CJK_G = new RegExp(`[${CJK}]`, 'g');
export const isCjk = (text: string) => CJK_RE.test(text);

/** Seconds a line needs on screen to be read once at an easy pace: 0.6 s plus about 3 words or 6 CJK characters a
 * second, never under 1.5 s (the measure @moga/motion and MOGA's lint use). */
export function readTime(text: string): number {
  const cjk = (text.match(CJK_G) ?? []).length;
  const words = text.replace(CJK_G, ' ').split(/\s+/).filter(Boolean).length;
  return Math.max(1.5, 0.6 + words / 3 + cjk / 6);
}

/** When a part leaves, in seconds from the element's start. A hold given (above 0) counts from when it landed;
 * otherwise it leaves so that its exit (`exitLen` seconds) ends with the element, though never less than 1.5 s (or its
 * reading time, if shorter) after it landed. An element with no end holds for its reading time. */
export function leaveAt(ctx: Pick<Ctx, 'duration'>, landed: number, hold: number, read: number, exitLen: number): number {
  if (hold > 0) return landed + hold;
  if (ctx.duration > 0 && Number.isFinite(ctx.duration)) return Math.max(landed + Math.min(read, 1.5), ctx.duration - exitLen);
  return landed + read;
}

/** The units a line moves by, in reading order: a word for Latin, a character for CJK; runs of spaces kept as their
 * own unit, so the text the units join back into is exactly the text given (no space added or lost). */
export function unitsOf(text: string): string[] {
  return text.match(new RegExp(`[${CJK}]|[^\\s${CJK}]+|\\s+`, 'g')) ?? [];
}

/** The characters of a text as a person counts them (a surrogate pair or an emoji is one). */
export const charsOf = (text: string) => [...text];

/** Seconds between one unit and the next: a word every 55 ms, a CJK character every 35 ms, squeezed so the whole line
 * is in motion within `spread` seconds (a long line must not take longer to arrive than to read). */
export function staggerOf(n: number, cjk: boolean, spread = 0.6): number {
  const base = cjk ? 0.035 : 0.055;
  return n > 1 ? Math.min(base, spread / (n - 1)) : 0;
}

/** A number in [0, 1) from two integers, the same in every render: per-unit, per-frame variation (a scramble glyph, a
 * typing rhythm) without Math.random. */
export function hash(a: number, b = 0): number {
  let x = (Math.imul(a | 0, 0x9e3779b1) ^ Math.imul((b | 0) + 0x632be5ab, 0x85ebca6b)) >>> 0;
  x = Math.imul(x ^ (x >>> 15), 0x2c1b3c6d) >>> 0;
  x = Math.imul(x ^ (x >>> 12), 0x297a2d39) >>> 0;
  return ((x ^ (x >>> 15)) >>> 0) / 4294967296;
}

/** The type size in px at 1080p for a line of n characters, when the person gave none (0): a few words large, a
 * sentence smaller, never under 60. */
export function autoSize(text: string, given: number): number {
  if (given > 0) return given;
  const n = [...text].length * (isCjk(text) ? 1.8 : 1);
  return n <= 10 ? 200 : n <= 18 ? 160 : n <= 30 ? 112 : n <= 48 ? 80 : 60;
}

/** Make an element, with a class and children. */
export function h(tag: string, cls = '', ...kids: (Node | string)[]): HTMLElement {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  e.append(...kids);
  return e;
}

/** CSS every kinetic component shares, scoped to its tag. Sizes are in em of the tag's own font size, which renderAt
 * sets from the box (1 em = 1 px at 1080p). `.m` is a mask a unit rises out of; `.u` a moving unit. */
export function baseCss(tag: string): string {
  return `
    ${tag} { display: block; position: relative; overflow: visible; font-family: var(--md-sys-typescale-display-large-font, 'Google Sans Flex Variable', sans-serif);
      color: var(--md-sys-color-on-surface); font-kerning: normal; -webkit-font-smoothing: antialiased; }
    ${tag} .m { display: inline-block; overflow: hidden; vertical-align: top; padding: 0.06em 0.02em 0.14em; margin: -0.06em -0.02em -0.14em; }
    ${tag} .u { display: inline-block; will-change: transform, opacity, filter; }
    ${tag} .accent { color: var(--md-sys-color-primary); }
  `;
}

/** The size (in em) that keeps each word of `text` on one line inside the box's width less its 10 % margins: `em`,
 * or smaller when the box is narrow. Measured with the line's own font on a canvas, never from the moving layout, so
 * every frame gets the same answer in any order. */
let measurer: CanvasRenderingContext2D | null = null;
export function fitEm(text: string, em: number, k: number, line: HTMLElement, width: number): number {
  if (!(width > 0) || !text) return em;
  measurer ??= document.createElement('canvas').getContext('2d');
  if (!measurer) return em;
  const cs = getComputedStyle(line);
  const px = em * k;
  measurer.font = `${cs.fontStyle} ${cs.fontWeight} ${px}px ${cs.fontFamily}`;
  const words = isCjk(text) ? [...text] : text.split(/\s+/);
  // a little room for letter-spacing and for the effects that open the letters up
  const wide = Math.max(0, ...words.map((w) => measurer!.measureText(w).width + 0.06 * px * [...w].length));
  const room = width * 0.8;
  return wide > room ? (em * room) / wide : em;
}

/** The scale of a box: 1 at 1080 px high (a full frame at 1080p), 2 at 4K. A box with no size counts as 1080p. */
export const scaleOf = (ctx: Pick<Ctx, 'height'>) => (ctx.height > 0 ? ctx.height / 1080 : 1);

/** Set a style only when it changed (most frames change little). */
export function set(e: HTMLElement, prop: string, v: string) {
  const s = e.style as unknown as Record<string, string>;
  if (s[prop] !== v) s[prop] = v;
}

/** Where `accent` sits in `text`, as [from, to) character offsets (none: [-1, -1]). */
export function accentRange(text: string, accent: string): [number, number] {
  if (!accent) return [-1, -1];
  const at = text.indexOf(accent);
  if (at < 0) return [-1, -1];
  const from = charsOf(text.slice(0, at)).length;
  return [from, from + charsOf(accent).length];
}
