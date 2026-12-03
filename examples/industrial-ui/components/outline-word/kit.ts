// Shared by the Industrial UI components: each folder keeps its own copy so it builds alone, and
// scripts/official-package.ts refuses to pack when the copies differ. Everything here is pure: a frame is drawn from t,
// props and ctx alone. The look: paper and ink, one accent used only as a fill, a corner cut off whatever can be
// pressed, wide upper-case Latin over bold Chinese, real numbers as ornament, 1 px rules, short mechanical motion.
import { SAIRA_WOFF2 } from './font.ts';

/** What renderAt's ctx gives a component (runtime/runtime.ts). */
export type Ctx = {
  width: number;
  height: number;
  /** Seconds the element is on screen. */
  duration: number;
  fps: number;
  frame: number;
  theme: 'light' | 'dark';
  src?: (path: string) => string;
  wait?: (p: Promise<unknown>) => void;
  /** A token's value in the theme shown: token('iu.type.title') */
  token?: (name: string) => unknown;
};

/**
 * The look's type scale, in px at 1080p: every size a component writes is one of these steps (times its `scale`). A
 * film retunes a step for every component at once with a dimension token `iu.type.<step>` in its tokens file (MOGA
 * tokens, e.g. { "iu": { "type": { "label": { "$type": "dimension", "$value": "26px" } } } }). The small steps sit on
 * MOGA's text floor at 1080p (20 px is an error, 24 px a warning): label at 24, and only the screen frame's counters at
 * micro, 20.
 */
export const TYPE = { micro: 20, label: 24, caption: 28, body: 32, lead: 44, title: 76, headline: 120, display: 190, hero: 340 } as const;
export type TypeStep = keyof typeof TYPE;
/** A step of the type scale, from the film's `iu.type.<step>` token when it sets one. */
export function typeSize(ctx: Ctx, step: TypeStep): number {
  const v = ctx.token?.(`iu.type.${step}`);
  const n = typeof v === 'number' ? v : parseFloat(String(v ?? ''));
  return Number.isFinite(n) && n > 0 ? n : TYPE[step];
}
/**
 * The look's weights: every font-weight a component writes is one of these steps. A film retunes a step for every
 * component at once with a number token `iu.weight.<step>` (e.g. { "iu": { "weight": { "heavy": { "$type": "number",
 * "$value": 900 } } } }). Wide English runs heavy (800), bold Chinese black (900), labels semibold (600).
 */
export const WEIGHT = { regular: 400, medium: 500, semibold: 600, bold: 700, heavy: 800, black: 900 } as const;
export type WeightStep = keyof typeof WEIGHT;
/** A weight step, from the film's `iu.weight.<step>` token when it sets one (1 to 1000). */
export function weight(ctx: Ctx, step: WeightStep): number {
  const v = ctx.token?.(`iu.weight.${step}`);
  const n = typeof v === 'number' ? v : parseFloat(String(v ?? ''));
  return Number.isFinite(n) && n >= 1 && n <= 1000 ? Math.round(n) : WEIGHT[step];
}
/** A weight step in CSS: the custom property weightVars sets, falling back to the step's default. */
export const weightCss = (step: WeightStep): string => `var(--iu-w-${step}, ${WEIGHT[step]})`;
/** Writes the film's weights onto the element as --iu-w-<step>, so its CSS (weightCss) follows the tokens. */
export function weightVars(el: HTMLElement, ctx: Ctx): void {
  for (const step of Object.keys(WEIGHT) as WeightStep[]) {
    const v = String(weight(ctx, step));
    if (el.style.getPropertyValue(`--iu-w-${step}`) !== v) el.style.setProperty(`--iu-w-${step}`, v);
  }
}
/**
 * A px string for a step at a scale: font(ctx, 'label', k). A small step (micro, label, caption) never goes under
 * micro however far the component is scaled down, so labels stay legible on a small card.
 */
export const font = (ctx: Ctx, step: TypeStep, k = 1) => {
  const v = typeSize(ctx, step) * k;
  const floor = step === 'micro' || step === 'label' || step === 'caption' ? typeSize(ctx, 'micro') : 0;
  return `${Math.max(v, floor).toFixed(2)}px`;
};

export const clamp = (v: number, a = 0, b = 1) => Math.min(b, Math.max(a, v));
export const mix = (a: number, b: number, k: number) => a + (b - a) * k;

/** A CSS cubic-bezier as a function of progress 0–1. */
export function bezier(x1: number, y1: number, x2: number, y2: number) {
  const cx = 3 * x1,
    bx = 3 * (x2 - x1) - cx,
    ax = 1 - cx - bx;
  const cy = 3 * y1,
    by = 3 * (y2 - y1) - cy,
    ay = 1 - cy - by;
  const xs = (s: number) => ((ax * s + bx) * s + cx) * s;
  const ys = (s: number) => ((ay * s + by) * s + cy) * s;
  return (u: number) => {
    if (u <= 0) return 0;
    if (u >= 1) return 1;
    let lo = 0,
      hi = 1,
      s = u;
    for (let i = 0; i < 24; i++) {
      const x = xs(s);
      if (Math.abs(x - u) < 1e-5) break;
      if (x < u) lo = s;
      else hi = s;
      s = (lo + hi) / 2;
    }
    return ys(s);
  };
}
/** Arrives fast and settles: things appearing, rows stepping in. */
export const SNAP = bezier(0.16, 1, 0.3, 1);
/** Starts slow and stops hard: shutters, wipes, fills, and every exit. */
export const MECH = bezier(0.7, 0, 0.2, 1);
/** Plain changes: a strip sweeping, a colour changing. */
export const EASE = bezier(0.2, 0.7, 0.1, 1);

/** Progress 0–1 of a move that starts at `at` and lasts `dur`, through a curve. */
export const step = (t: number, at: number, dur: number, curve = SNAP) => curve(clamp((t - at) / Math.max(dur, 1e-6)));
/** Exit progress 0–1 over the last `dur` seconds of the element (0 while the element has no end). */
export const leaving = (t: number, ctx: Ctx, dur: number) =>
  Number.isFinite(ctx.duration) && ctx.duration > 0 ? MECH(clamp((t - (ctx.duration - dur)) / dur)) : 0;

export const ACCENTS: Record<string, string> = { yellow: '#FFFA00', lime: '#B8FF3D', ice: '#7DE6FF', amber: '#FFB31F' };
const PAPERS: Record<string, Record<'light' | 'dark', [string, string, string, string]>> = {
  // paper, panel, rule, chip
  neutral: { light: ['#F4F4F2', '#FFFFFF', '#D9D9D6', '#E4E4E0'], dark: ['#191919', '#222222', '#353535', '#2E2E2E'] },
  warm: { light: ['#F3F1EA', '#FFFEFA', '#DCD8CC', '#E7E3D8'], dark: ['#1B1A17', '#24221E', '#38352F', '#302D28'] },
  cool: { light: ['#F0F3F5', '#FFFFFF', '#D3DADF', '#E0E6EA'], dark: ['#171A1C', '#1F2326', '#323A3F', '#2A3034'] },
};
export type Palette = {
  paper: string;
  panel: string;
  ink: string;
  ink2: string;
  rule: string;
  chip: string;
  /** the one accent: here, press this, look at this. A fill, never a line or text on light. */
  signal: string;
  onSignal: string;
  /** a line that means "here": ink on light, the accent on dark */
  trace: string;
  tagBg: string;
  tagFg: string;
  bar: string;
  barText: string;
  tri: [string, string, string];
};
/** The colours for a theme, accent (a name from ACCENTS or any colour) and paper (neutral, warm, cool). */
export function palette(theme: 'light' | 'dark', accent = 'yellow', paper = 'neutral'): Palette {
  const dark = theme === 'dark';
  const [pp, panel, rule, chip] = (PAPERS[paper] ?? PAPERS.neutral!)[dark ? 'dark' : 'light'];
  const signal = ACCENTS[accent] ?? (accent || ACCENTS.yellow!);
  return {
    paper: pp,
    panel,
    ink: dark ? '#EDEDED' : '#161616',
    ink2: dark ? '#A3A3A3' : '#5C5C5C',
    rule,
    chip,
    signal,
    onSignal: '#161616',
    trace: dark ? signal : '#161616',
    tagBg: dark ? '#3A3A3A' : '#161616',
    tagFg: dark ? '#EDEDED' : '#FFFFFF',
    bar: '#161616',
    barText: '#EDEDED',
    tri: ['#FF00F0', signal, '#00FFA2'],
  };
}
/** A colour at an opacity (hex in, rgba out). */
export function alpha(hex: string, a: number): string {
  const m = /^#?([0-9a-f]{6})/i.exec(hex);
  if (!m) return hex;
  const n = parseInt(m[1]!, 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
}

/** The faces: a wide geometric Latin (Saira, bundled) with the system's plain Chinese sans behind it. */
export const FACE = "'IU Saira', 'Noto Sans SC', 'Noto Sans CJK SC', 'Source Han Sans SC', 'PingFang SC', 'Microsoft YaHei', system-ui, sans-serif";
export const CJK = "'Noto Sans SC', 'Noto Sans CJK SC', 'Source Han Sans SC', 'PingFang SC', 'Microsoft YaHei', system-ui, sans-serif";
let loading: Promise<unknown> | null = null;
/** Adds the bundled face to the page once, and holds the first frame until it is ready. */
export function useFont(ctx: Ctx) {
  if (!loading) {
    const face = new FontFace('IU Saira', `url(data:font/woff2;base64,${SAIRA_WOFF2})`, { weight: '100 900', stretch: '50% 125%' });
    (document.fonts as unknown as { add(f: FontFace): void }).add(face);
    loading = face.load().catch(() => undefined);
  }
  ctx.wait?.(loading);
}

/** Make an element, with a class and children. */
export function h(tag: string, cls = '', ...kids: (Node | string)[]): HTMLElement {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  e.append(...kids);
  return e;
}
const SVGNS = 'http://www.w3.org/2000/svg';
/** Make an SVG element with attributes. */
export function s(tag: string, attrs: Record<string, string | number> = {}, ...kids: Node[]): SVGElement {
  const e = document.createElementNS(SVGNS, tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, String(v));
  e.append(...kids);
  return e;
}
/** Set a style only when it changed (most frames change little). */
export function set(e: HTMLElement | SVGElement, prop: string, v: string) {
  const st = e.style as unknown as Record<string, string>;
  if (st[prop] !== v) st[prop] = v;
}
export function attr(e: Element, k: string, v: string | number) {
  const sv = String(v);
  if (e.getAttribute(k) !== sv) e.setAttribute(k, sv);
}
export function text(e: Element, v: string) {
  if (e.textContent !== v) e.textContent = v;
}

/** A clip-path polygon for a w×h box with corners cut (px): the cut-corner shape that means "can be pressed". */
export function cut(w: number, h: number, c: { tl?: number; tr?: number; br?: number; bl?: number }): string {
  const { tl = 0, tr = 0, br = 0, bl = 0 } = c;
  const p = [
    [tl, 0],
    [w - tr, 0],
    [w, tr],
    [w, h - br],
    [w - br, h],
    [bl, h],
    [0, h - bl],
    [0, tl],
  ];
  return `polygon(${p.map(([x, y]) => `${x!.toFixed(1)}px ${y!.toFixed(1)}px`).join(',')})`;
}
/** 45° hatching, ink at 22%: empty states, the shadow of a frame, a band after a title. */
export const hatch = (ink: string, u = 1) =>
  `repeating-linear-gradient(-45deg, transparent 0 ${(5 * u).toFixed(2)}px, ${alpha(ink, 0.22)} ${(5 * u).toFixed(2)}px ${(6.5 * u).toFixed(2)}px)`;

/** A seeded random stream (mulberry32): every render scatters the same way. */
export function rng(seed: number) {
  let a = seed >>> 0 || 1;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const GLYPHS = 'ABCDEFGHJKLMNPQRSTUVWXYZ0123456789#/<>=+';
const isWide = (c: string) => /[⺀-鿿豈-﫿＀-￯]/.test(c);
/**
 * Text that decodes: characters settle from left to right as k goes 0 → 1, the ones not yet settled shown as random
 * glyphs that change every few frames (seeded by the frame, so a render matches the preview). Spaces stay spaces; a
 * Chinese character not yet settled is a blank of its width, so nothing jumps when it lands.
 */
export function decode(str: string, k: number, frame: number, seed = 1): string {
  if (k >= 1) return str;
  const chars = [...str];
  const settled = Math.floor(chars.length * clamp(k) + 1e-6);
  const shown = Math.ceil(chars.length * clamp(k * 1.6));
  const r = rng(seed * 7919 + Math.floor(frame / 2));
  return chars
    .map((c, i) => {
      if (i < settled || c === ' ' || c === '\n') return c;
      if (i >= shown) return isWide(c) ? '　' : ' ';
      return isWide(c) ? '　' : GLYPHS[Math.floor(r() * GLYPHS.length)]!;
    })
    .join('');
}

/** Lines of `a|b|c` into cells. */
export const rows = (v: string): string[][] =>
  String(v ?? '')
    .split(/\n|;/)
    .map((l) => l.trim())
    .filter(Boolean)
    .map((l) => l.split('|').map((c) => c.trim()));

/** The base CSS every component shares, scoped to its tag: it fills its box, takes no pointer, draws no radius. */
export function baseCss(tag: string): string {
  return `${tag} { display: block; position: relative; pointer-events: none; overflow: visible; font-family: ${FACE}; font-synthesis: none; -webkit-font-smoothing: antialiased; }
    ${tag} * { box-sizing: border-box; border-radius: 0; }
    ${tag} .eyebrow { font-weight: ${weightCss('semibold')}; font-stretch: 125%; letter-spacing: 0.14em; text-transform: uppercase; white-space: nowrap; }
    ${tag} .num { font-variant-numeric: tabular-nums; font-stretch: 112%; }
    ${tag} .cjk { font-family: ${CJK}; }`;
}

/** Marks a substring of a line with the accent behind it: returns [before, marked, after]. */
export function splitMark(str: string, mark: string): [string, string, string] {
  if (!mark) return [str, '', ''];
  const i = str.indexOf(mark);
  if (i < 0) return [str, '', ''];
  return [str.slice(0, i), mark, str.slice(i + mark.length)];
}

/** The props every component shares: its accent and paper, and how it leaves. */
export type Look = { accent?: string; paper?: string; theme?: 'auto' | 'light' | 'dark'; exit?: 'wipe' | 'fade' | 'none' };
/** The theme a component draws in: its own `theme` prop when set, else the film's. */
export const themeOf = (p: Look, ctx: Ctx): 'light' | 'dark' => (p.theme === 'light' || p.theme === 'dark' ? p.theme : ctx.theme);
/**
 * How a component leaves over its last 0.45 s: wipe (a mechanical clip from the left while it slides a little after
 * it), fade, or none (it stays whole until the shot ends: under a transition or at a cut, which is the default).
 */
export function exitStyle(root: HTMLElement, t: number, ctx: Ctx, exit: string | undefined) {
  const k = exit === 'wipe' || exit === 'fade' ? leaving(t, ctx, 0.45) : 0;
  if (exit === 'fade') {
    set(root, 'opacity', (1 - k).toFixed(3));
    set(root, 'clipPath', 'none');
    set(root, 'translate', '0px 0px');
  } else {
    set(root, 'opacity', '1');
    set(root, 'clipPath', k > 0 ? `inset(-10% -10% -10% ${(k * 110 - 10).toFixed(2)}%)` : 'none');
    set(root, 'translate', k > 0 ? `${(-k * 24).toFixed(2)}px 0px` : '0px 0px');
  }
}
