// Shared by the transition components (wipe-panels, shape-reveal, tile-dissolve, ink-reveal, light-sweep, whip-blur):
// each folder keeps its own copy so it builds alone, and scripts/official-package.ts refuses to pack when the copies
// differ. Everything here is pure: a frame is drawn from t, props and ctx alone.
//
// A transition component is an overlay placed across a cut: it covers the frame on the way in, the shots change
// underneath while it covers (the cut sits at the middle of the element), and it uncovers on the way out.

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

export const clamp = (v: number, a = 0, b = 1) => Math.min(b, Math.max(a, v));
export const mix = (a: number, b: number, k: number) => a + (b - a) * k;

/** Covering: accelerates in, lands hard at full cover (the cut hides under the hardest moment). */
export const COVER = { curve: 'inOutQuart', dur: 1 };
/** Uncovering: leaves fast and settles soft, so the new shot is revealed with energy and lands calm. */
export const REVEAL = { curve: 'outQuart', dur: 1 };

/** The element's length when it has none (placed with no end): 0.9 s, a cut in the middle. */
export const DEFAULT_LENGTH = 0.9;

/** Where a transition is at time t of an element `length` seconds long that stays fully covered for `hold` seconds
 * around its middle (the cut): `cover` 0 → 1 on the way in, `reveal` 0 → 1 on the way out, and whether it covers the
 * whole frame now (`covered`, the moment the cut may happen). A `progress` of 0 or more (keyed) sets the phase
 * instead: 0 → 1 covers, 1 → 2 uncovers. */
export function phase(t: number, length: number, hold: number, progress = -1): { cover: number; reveal: number; covered: boolean } {
  // a keyed progress (0 → 1 covers, 1 → 2 uncovers) wins over the clock
  if (progress >= 0) {
    const cover = clamp(progress);
    const reveal = clamp(progress - 1);
    return { cover, reveal, covered: cover >= 1 && reveal <= 0 };
  }
  const L = length > 0 && Number.isFinite(length) ? length : DEFAULT_LENGTH;
  const hd = clamp(hold, 0, L * 0.6);
  const half = (L - hd) / 2;
  const cover = clamp(t / half);
  const reveal = clamp((t - half - hd) / half);
  return { cover, reveal, covered: cover >= 1 && reveal <= 0 };
}

/** The colours a transition paints with, by palette: M3 colour roles, strongest first. */
export const PALETTES: Record<string, string[]> = {
  primary: ['primary', 'primary-container', 'tertiary'],
  tertiary: ['tertiary', 'tertiary-container', 'primary'],
  secondary: ['secondary', 'secondary-container', 'primary-container'],
  inverse: ['inverse-surface', 'primary', 'surface-container-highest'],
  surface: ['surface-container-highest', 'surface-container', 'primary-container'],
};
export const roleVar = (role: string) => `var(--md-sys-color-${role})`;
export const paletteOf = (name: string) => PALETTES[name] ?? PALETTES.primary!;

/** A number in [0, 1) from two integers, the same in every render (no Math.random). */
export function hash(a: number, b = 0): number {
  let x = (Math.imul(a | 0, 0x9e3779b1) ^ Math.imul((b | 0) + 0x632be5ab, 0x85ebca6b)) >>> 0;
  x = Math.imul(x ^ (x >>> 15), 0x2c1b3c6d) >>> 0;
  x = Math.imul(x ^ (x >>> 12), 0x297a2d39) >>> 0;
  return ((x ^ (x >>> 15)) >>> 0) / 4294967296;
}

/** Make an element, with a class and children. */
export function h(tag: string, cls = '', ...kids: (Node | string)[]): HTMLElement {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  e.append(...kids);
  return e;
}

/** Make an SVG element with attributes. */
export function svg(tag: string, attrs: Record<string, string | number> = {}): SVGElement {
  const e = document.createElementNS('http://www.w3.org/2000/svg', tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, String(v));
  return e;
}

/** Set a style only when it changed (most frames change little). */
export function set(e: HTMLElement | SVGElement, prop: string, v: string) {
  const s = e.style as unknown as Record<string, string>;
  if (s[prop] !== v) s[prop] = v;
}

/** Set an attribute only when it changed. */
export function attr(e: Element, name: string, v: string) {
  if (e.getAttribute(name) !== v) e.setAttribute(name, v);
}

/** CSS every transition shares, scoped to its tag: it fills its box (the frame) and never takes a pointer. */
export function baseCss(tag: string): string {
  return `${tag} { display: block; position: relative; overflow: hidden; pointer-events: none; }
    ${tag} > * { position: absolute; inset: 0; }`;
}
