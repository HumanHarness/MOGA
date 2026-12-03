// Shared by the motion components (title-card, lower-third, list-reveal, quote, end-card, subtitles): each folder
// keeps its own copy so it builds alone, and scripts/motion-package.ts refuses to pack when the copies differ.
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
  theme: 'light' | 'dark';
};

// The curves every part uses, so the six read as one family.
/** A line of type rising out of its mask: a quick start and a long, soft landing (quartic out). */
export const REVEAL = { curve: 'out(4)', dur: 0.8 };
/** A secondary line or a word arriving: gentler and shorter. */
export const ARRIVE = { curve: 'out(3)', dur: 0.6 };
/** Opacity in: quick at first, easing off. */
export const FADE = { curve: 'out(2)', dur: 0.45 };
/** Leaving: accelerates away, about half as long as arriving. */
export const LEAVE = { curve: 'in(3)', dur: 0.38 };
/** A rule or bar drawing itself on: eases in and out, never past its end. */
export const DRAW = { curve: 'inOut(3)', dur: 0.7 };
/** A small solid part (a dot, a button) popping in: M3 Expressive's fast spatial spring, which swings a little past. */
export const POP = '{md.sys.motion.spring.expressive.spatial.fast}';
/** A part that settles into place with a little give. */
export const SETTLE = '{md.sys.motion.spring.expressive.spatial.default}';

export const clamp = (v: number, a = 0, b = 1) => Math.min(b, Math.max(a, v));
export const mix = (a: number, b: number, k: number) => a + (b - a) * k;

const CJK_RE = /[぀-ヿ㐀-鿿가-힯＀-￯]/;
const CJK_G = /[぀-ヿ㐀-鿿가-힯＀-￯]/g;
export const isCjk = (text: string) => CJK_RE.test(text);

/** Seconds a line needs on screen to be read once at an easy pace: 0.6 s plus about 3 words or 6 CJK characters a
 * second, never under 1.5 s. The same measure MOGA's recipes and lint use. */
export function readTime(text: string): number {
  const cjk = (text.match(CJK_G) ?? []).length;
  const words = text.replace(CJK_G, ' ').split(/\s+/).filter(Boolean).length;
  return Math.max(1.5, 0.6 + words / 3 + cjk / 6);
}

/** When a part leaves, in seconds from the element's start. A hold given (above 0) counts from when it landed;
 * otherwise it leaves so that its exit (`exitLen` seconds) ends with the element, which is how a person times it on the
 * timeline, though never less than 1.5 s (or its reading time, if shorter) after it landed. An element with no end
 * holds for its reading time. */
export function leaveAt(ctx: Ctx, landed: number, hold: number, read: number, exitLen: number): number {
  if (hold > 0) return landed + hold;
  if (ctx.duration > 0 && Number.isFinite(ctx.duration)) return Math.max(landed + Math.min(read, 1.5), ctx.duration - exitLen);
  return landed + read;
}

/** The units a line enters by, in reading order: a word for Latin, a character for CJK; spaces kept as their own. */
export function unitsOf(text: string): string[] {
  return text.match(/[぀-ヿ㐀-鿿가-힯＀-￯]|[^\s぀-ヿ㐀-鿿가-힯＀-￯]+|\s+/g) ?? [];
}

/** Seconds between one unit and the next: a word every 55 ms, a CJK character every 35 ms, squeezed so the whole line
 * is in motion within `spread` seconds (a long line must not take longer to arrive than to read). */
export function staggerOf(n: number, cjk: boolean, spread = 0.6): number {
  const base = cjk ? 0.035 : 0.055;
  return n > 1 ? Math.min(base, spread / (n - 1)) : 0;
}

/** Make an element, with a class and children. */
export function h(tag: string, cls = '', ...kids: (Node | string)[]): HTMLElement {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  e.append(...kids);
  return e;
}

/** A line split into units: each unit sits in a mask (`.m`, clips to the line box) and rises out of it (`.u`).
 * Spaces stay plain text so the line wraps where it would. Returns the line and its moving units. */
export function maskedLine(cls: string, text: string): { line: HTMLElement; units: HTMLElement[] } {
  const line = h('div', cls);
  const units: HTMLElement[] = [];
  for (const u of unitsOf(text)) {
    if (/^\s+$/.test(u)) line.append(' ');
    else {
      const inner = h('span', 'u', u);
      units.push(inner);
      line.append(h('span', 'm', inner));
    }
  }
  return { line, units };
}

/** CSS every motion component shares, scoped to its tag. Sizes are in em of the tag's own font size, which renderAt
 * sets from the box (1 em = 1 px at 1080p). */
export function baseCss(tag: string): string {
  return `
    ${tag} { display: block; position: relative; overflow: visible; font-family: var(--md-sys-typescale-display-large-font, 'Google Sans Flex Variable', sans-serif);
      color: var(--md-sys-color-on-surface); font-kerning: normal; -webkit-font-smoothing: antialiased; }
    ${tag} .m { display: inline-block; overflow: hidden; vertical-align: top; padding: 0.06em 0.02em 0.14em; margin: -0.06em -0.02em -0.14em; }
    ${tag} .u { display: inline-block; will-change: transform, opacity; }
  `;
}

/** The scale of a box: 1 at 1080 px high (a full frame at 1080p), 2 at 4K. A box with no size counts as 1080p. */
export const scaleOf = (ctx: Ctx) => (ctx.height > 0 ? ctx.height / 1080 : 1);

/** Set a style only when it changed (most frames change little). */
export function set(e: HTMLElement, prop: string, v: string) {
  const s = e.style as unknown as Record<string, string>;
  if (s[prop] !== v) s[prop] = v;
}
