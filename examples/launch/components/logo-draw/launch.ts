// Shared by the launch components (logo-draw, claim-slam, name-reveal, url-reveal, countdown-flip): each folder keeps its
// own copy so it builds alone, and scripts/official-package.ts refuses to pack when the copies differ.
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
  frame: number;
  theme: 'light' | 'dark';
};

// One family of curves, the same as the other official packs.
/** Something arriving: a quick start and a long, soft landing (quartic out). */
export const GROW = { curve: 'out(4)', dur: 1.0 };
/** A stroke drawing at a hand's pace: eases in and out. */
export const DRAW = { curve: 'inOut(2)', dur: 1.1 };
/** A word hitting hard: almost all of the move in the first frames. */
export const HIT = { curve: 'outExpo', dur: 0.32 };
/** A secondary part arriving. */
export const ARRIVE = { curve: 'out(3)', dur: 0.6 };
/** Opacity in. */
export const FADE = { curve: 'out(2)', dur: 0.4 };
/** Leaving: accelerates away, about half as long as arriving. */
export const LEAVE = { curve: 'in(3)', dur: 0.4 };
/** A reel or a flap landing: fast, then a long settle. */
export const LAND = { curve: 'outExpo', dur: 0.9 };
/** A mark popping in: M3 Expressive's fast spatial spring, which swings a little past. */
export const POP = '{md.sys.motion.spring.expressive.spatial.fast}';

export const clamp = (v: number, a = 0, b = 1) => Math.min(b, Math.max(a, v));
export const mix = (a: number, b: number, k: number) => a + (b - a) * k;

/** When it leaves, in seconds from the element's start: after `hold` seconds settled when given, otherwise so its exit
 * ends with the element (never under 1.5 s after it settled). An element with no end holds 2.5 s. */
export function leaveAt(ctx: Pick<Ctx, 'duration'>, landed: number, hold: number, exitLen = LEAVE.dur): number {
  if (hold > 0) return landed + hold;
  if (ctx.duration > 0 && Number.isFinite(ctx.duration)) return Math.max(landed + 1.5, ctx.duration - exitLen);
  return landed + 2.5;
}

/** The scale of a box: 1 at 1920 × 1080, so a launch scene reads the same at any size it is given. */
export const unitOf = (ctx: Pick<Ctx, 'width' | 'height'>) => Math.max(0.25, Math.min((ctx.width || 1920) / 1920, (ctx.height || 1080) / 1080));

/** Make an element, with a class and children. */
export function h(tag: string, cls = '', ...kids: (Node | string)[]): HTMLElement {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  e.append(...kids);
  return e;
}

const SVG = 'http://www.w3.org/2000/svg';
/** Make an SVG element with attributes. */
export function s(tag: string, attrs: Record<string, string | number> = {}): SVGElement {
  const e = document.createElementNS(SVG, tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, String(v));
  return e;
}

/** Set a style only when it changed (most frames change little). */
export function set(e: HTMLElement | SVGElement, prop: string, v: string) {
  const st = e.style as unknown as Record<string, string>;
  if (st[prop] !== v) st[prop] = v;
}

/** Set an attribute only when it changed. */
export function attr(e: Element, name: string, v: string | number) {
  const str = String(v);
  if (e.getAttribute(name) !== str) e.setAttribute(name, str);
}

/** Set text only when it changed. */
export function text(e: Element, v: string) {
  if (e.textContent !== v) e.textContent = v;
}

/** CSS every launch component shares, scoped to its tag. Colours are the scheme's roles, so a scene follows light,
 * dark and the project's seed; the face is the display face. */
export function baseCss(tag: string): string {
  return `
    ${tag} { display: block; position: relative; overflow: hidden; font-family: var(--md-sys-typescale-display-large-font, 'Google Sans Flex Variable', sans-serif);
      color: var(--md-sys-color-on-surface); -webkit-font-smoothing: antialiased; font-kerning: normal; }
    ${tag} .stage { position: absolute; inset: 0; transform-origin: 50% 50%; }
    ${tag} .abs { position: absolute; }
  `;
}

/** The parts every scene shares: a slow push in (2 %) while it holds after `landed`, leaving together (shrinking a
 * little and fading), and `focus` pushing it back. Returns how far it has left (0 to 1). */
export function stageAt(stage: HTMLElement, t: number, landed: number, out: number, exit: boolean, focus: number, u: number, ctx: Ctx): number {
  const l = exit && t > out ? clamp(ctx.ease(LEAVE, t - out)) : 0;
  const f = clamp(focus);
  const drift = clamp((t - landed) / Math.max(1, out - landed + 1));
  const push = 1 + 0.02 * (0.5 - Math.cos(Math.PI * drift) / 2);
  set(stage, 'transform', `scale(${(push * mix(0.94, 1, f) * (1 - l * 0.05)).toFixed(5)})`);
  set(stage, 'opacity', (mix(0.3, 1, f) * (1 - l)).toFixed(3));
  set(stage, 'filter', f < 0.999 ? `blur(${((1 - f) * 10 * u).toFixed(2)}px)` : '');
  return l;
}

let measurer: CanvasRenderingContext2D | null = null;
/** The widest of these strings, in px, in an element's font at a size (measured on a canvas, never from the moving
 * layout, so every frame gets the same answer in any order). */
export function widest(strings: string[], like: HTMLElement, px: number): number {
  measurer ??= document.createElement('canvas').getContext('2d');
  if (!measurer) return 0;
  const cs = getComputedStyle(like);
  measurer.font = `${cs.fontStyle} ${cs.fontWeight} ${px}px ${cs.fontFamily}`;
  return Math.max(0, ...strings.map((w) => measurer!.measureText(w).width));
}

/** The largest size, up to `px`, at which the text fits `room` px wide in this element's font. */
export function fitPx(textStr: string, like: HTMLElement, px: number, room: number): number {
  const w = widest([textStr], like, px);
  return w > room && w > 0 ? (px * room) / w : px;
}

/** A number in [0, 1) from two integers, the same in every render: a reel's glyphs without Math.random. */
export function hash(a: number, b = 0): number {
  let x = (Math.imul(a | 0, 0x9e3779b1) ^ Math.imul((b | 0) + 0x632be5ab, 0x85ebca6b)) >>> 0;
  x = Math.imul(x ^ (x >>> 15), 0x2c1b3c6d) >>> 0;
  x = Math.imul(x ^ (x >>> 12), 0x297a2d39) >>> 0;
  return ((x ^ (x >>> 15)) >>> 0) / 4294967296;
}
