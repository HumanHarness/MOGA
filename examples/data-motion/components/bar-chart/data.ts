// Shared by the data motion components (bar-chart, line-chart, ring-stat, count-up, dumbbell-chart, unit-grid): each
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
  frame: number;
  theme: 'light' | 'dark';
};

// One family of curves, the same as @moga/motion and @moga/kinetic-type.
/** A bar growing, a line drawing, a ring filling: a quick start and a long, soft landing (quartic out). */
export const GROW = { curve: 'out(4)', dur: 1.1 };
/** A number counting: decelerates longer than it grows, so the last digits settle where the eye can read them. */
export const COUNT = { curve: 'out(4)', dur: 1.5 };
/** A secondary part arriving: gentler and shorter. */
export const ARRIVE = { curve: 'out(3)', dur: 0.6 };
/** Opacity in. */
export const FADE = { curve: 'out(2)', dur: 0.45 };
/** Leaving: accelerates away, about half as long as arriving. */
export const LEAVE = { curve: 'in(3)', dur: 0.4 };
/** A mark popping in (a dot, a cell, a chip): M3 Expressive's fast spatial spring, which swings a little past. */
export const POP = '{md.sys.motion.spring.expressive.spatial.fast}';

export const clamp = (v: number, a = 0, b = 1) => Math.min(b, Math.max(a, v));
export const mix = (a: number, b: number, k: number) => a + (b - a) * k;

/** One row of data: its label and value, and for a comparison the value it came from. */
export type Row = { label: string; value: number; from?: number };

/** Rows from text an agent writes by hand: "Q1: 12, Q2: 18.5" (or one a line); "2024 > 2025" values as "12 > 30"
 * for a comparison; a bare list "12, 18, 15" labels nothing. Thousands separators and units after the number are
 * ignored ("1,200", "12%"); anything that is not a number is left out. */
export function parseRows(text: string): Row[] {
  const num = (s: string) => {
    const m = s.replace(/(\d),(?=\d{3}\b)/g, '$1').match(/-?\d+(?:\.\d+)?/);
    return m ? Number(m[0]) : NaN;
  };
  const parts = String(text ?? '')
    .split(/\n|;|,(?!\d{3}\b)/)
    .map((s) => s.trim())
    .filter(Boolean);
  const rows: Row[] = [];
  for (const part of parts) {
    const at = part.lastIndexOf(':');
    const label = at >= 0 ? part.slice(0, at).trim() : '';
    const rest = at >= 0 ? part.slice(at + 1) : part;
    const [a, b] = rest.split('>');
    if (b !== undefined) {
      const from = num(a!),
        value = num(b);
      if (Number.isFinite(from) && Number.isFinite(value)) rows.push({ label, value, from });
    } else {
      const value = num(rest);
      if (Number.isFinite(value)) rows.push({ label, value });
    }
  }
  return rows;
}

/** Decimal places a value is written with ("12.5" → 1), so a count lands on the number as given. */
export function placesOf(...values: number[]): number {
  return Math.max(0, ...values.map((v) => (String(v).split('.')[1] ?? '').length));
}

/** A number as a reader sees it: thousands grouped, `places` decimals. */
export function fmt(v: number, places = 0): string {
  return v.toLocaleString('en-US', { minimumFractionDigits: places, maximumFractionDigits: places });
}

/** A round top for an axis: the next 1, 2, 2.5 or 5 × 10ⁿ at or above v, and the step between its gridlines. */
export function niceMax(v: number, lines = 4): { max: number; step: number } {
  if (!(v > 0)) return { max: 1, step: 0.25 };
  const raw = v / lines;
  const p = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * p).find((s) => s * lines >= v)!;
  return { max: step * lines, step };
}

/** When the chart leaves, in seconds from the element's start: after `hold` seconds settled when given, otherwise so
 * its exit ends with the element (never under 1.5 s after it settled). An element with no end holds 2.5 s. */
export function leaveAt(ctx: Pick<Ctx, 'duration'>, landed: number, hold: number, exitLen = LEAVE.dur): number {
  if (hold > 0) return landed + hold;
  if (ctx.duration > 0 && Number.isFinite(ctx.duration)) return Math.max(landed + 1.5, ctx.duration - exitLen);
  return landed + 2.5;
}

/** Type sizes in the design unit: big enough to read on video at a chart's usual size. */
export const TITLE = 64;
export const LABEL = 40;
export const VALUE = 50;
/** The height of the title row and the gap under it, in the design unit (0 with no title). */
export const titleRoom = (title: string) => (title ? TITLE * 1.1 + 48 : 0);

/** The unit every size is designed in: 1 at a 1600 × 900 box, so a chart reads the same at any size it is given. */
export const unitOf = (ctx: Pick<Ctx, 'width' | 'height'>) => Math.max(0.25, Math.min((ctx.width || 1600) / 1600, (ctx.height || 900) / 900));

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

/** CSS every data component shares, scoped to its tag. The tag's font size is the design unit (1 em = 1 px at a
 * 1600 × 900 box); colours are the scheme's roles, so a chart follows light, dark and the project's seed. */
export function baseCss(tag: string): string {
  return `
    ${tag} { display: block; position: relative; overflow: visible; font-family: var(--md-sys-typescale-display-large-font, 'Google Sans Flex Variable', sans-serif);
      color: var(--md-sys-color-on-surface); -webkit-font-smoothing: antialiased; font-variant-numeric: tabular-nums; }
    ${tag} .stage { position: absolute; inset: 0; transform-origin: 50% 55%; }
    ${tag} .title { position: absolute; left: 0; top: 0; font-size: ${TITLE}em; font-weight: 700; letter-spacing: -0.015em; line-height: 1.1; white-space: nowrap; }
    ${tag} .label { color: var(--md-sys-color-on-surface-variant); font-size: ${LABEL}em; line-height: 1.2; white-space: nowrap; }
    ${tag} .value { font-size: ${VALUE}em; font-weight: 700; line-height: 1; white-space: nowrap; }
    ${tag} .abs { position: absolute; }
  `;
}

/** The parts every chart shares: the title arriving first, a slow push in (1.5 %) while it holds after `landed`, the
 * whole chart leaving together, and `focus` pushing it back. Returns how far it has left (0 to 1). */
export function stageAt(
  stage: HTMLElement,
  title: HTMLElement | null,
  t: number,
  start: number,
  landed: number,
  out: number,
  exit: boolean,
  focus: number,
  u: number,
  ctx: Ctx,
): number {
  const l = exit && t > out ? clamp(ctx.ease(LEAVE, t - out)) : 0;
  if (title) {
    const a = clamp(ctx.ease(ARRIVE, t - start + 0.1));
    set(title, 'opacity', (clamp(ctx.ease(FADE, t - start + 0.1)) * (1 - l)).toFixed(3));
    set(title, 'transform', `translateY(${((1 - a) * 24 * u).toFixed(2)}px)`);
  }
  const f = clamp(focus);
  const drift = clamp((t - landed) / Math.max(1, out - landed + 1));
  const push = 1 + 0.015 * (0.5 - Math.cos(Math.PI * drift) / 2);
  set(stage, 'transform', `translateY(${(l * 40 * u).toFixed(2)}px) scale(${(push * mix(0.94, 1, f)).toFixed(5)})`);
  set(stage, 'opacity', (mix(0.3, 1, f) * (1 - l)).toFixed(3));
  set(stage, 'filter', f < 0.999 ? `blur(${((1 - f) * 10 * u).toFixed(2)}px)` : '');
  return l;
}
