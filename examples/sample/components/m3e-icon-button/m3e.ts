// What every M3 Expressive code layer shares: its colour and type tokens as CSS variables, the size table of buttons,
// their colour roles, a tiny DOM builder and Lucide icons. Each M3E component carries its own copy, so it builds and
// draws alone (a package may import only its own files); the copies are kept identical.
import { ICONS, ALIASES } from './icons.ts';

export const clamp = (v: number, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, v));
export const lerp = (a: number, b: number, k: number) => a + (b - a) * k;
/** A token reference ("{md.sys.color.primary}") as its CSS variable; anything else as it is. */
export const tokenCss = (v: string) => (/^\{[a-z0-9.-]+\}$/i.test(v) ? `var(--${v.slice(1, -1).replace(/\./g, '-')})` : v);
/** Between two colours, k of the way (in OKLab, as M3's state changes are). */
export const mix = (a: string, b: string, k: number) => {
  const r = clamp(k);
  return r <= 0 ? tokenCss(a) : r >= 1 ? tokenCss(b) : `color-mix(in oklab, ${tokenCss(a)}, ${tokenCss(b)} ${(r * 100).toFixed(2)}%)`;
};
/** A colour role of the scheme shown. */
export const role = (name: string) => `var(--md-sys-color-${name})`;
/** A state layer: the content colour laid over a container at an opacity (hover 8 %, press 10 %). */
export const stateLayer = (bg: string, fg: string, k: number) => (k <= 0 ? bg : `color-mix(in srgb, ${fg} ${(clamp(k) * 100).toFixed(2)}%, ${bg})`);
/** A type scale role as the CSS font shorthand. */
export const font = (name: string) => `var(--md-sys-typescale-${name})`;

export type Size = 'xs' | 's' | 'm' | 'l' | 'xl';
/** M3 Expressive button sizes: height, padding, icon, gap, type role, corner when square / pressed, narrow and wide widths. */
export const SIZES: Record<
  Size,
  { h: number; pad: number; icon: number; gap: number; type: string; square: number; pressed: number; narrow: number; wide: number; outline: number }
> = {
  xs: { h: 32, pad: 12, icon: 20, gap: 4, type: 'label-large', square: 12, pressed: 8, narrow: 28, wide: 40, outline: 1 },
  s: { h: 40, pad: 16, icon: 20, gap: 8, type: 'label-large', square: 12, pressed: 8, narrow: 32, wide: 52, outline: 1 },
  m: { h: 56, pad: 24, icon: 24, gap: 8, type: 'title-medium', square: 16, pressed: 12, narrow: 48, wide: 72, outline: 1 },
  l: { h: 96, pad: 48, icon: 32, gap: 12, type: 'headline-small', square: 28, pressed: 16, narrow: 64, wide: 128, outline: 2 },
  xl: { h: 136, pad: 64, icon: 40, gap: 16, type: 'headline-large', square: 28, pressed: 16, narrow: 104, wide: 184, outline: 3 },
};

type Colors = { bg: string; fg: string; border: string; shadow: number };
const c = (bg: string, fg: string, border = 'transparent', shadow = 0): Colors => ({ bg, fg, border, shadow });
/** A button's colours for its variant, toggled `selected` of the way when it is a toggle. */
export function buttonColors(variant: string, selected: number, toggle: boolean): Colors {
  const off = (
    {
      filled: toggle ? c(role('surface-container'), role('on-surface-variant')) : c(role('primary'), role('on-primary')),
      tonal: c(role('secondary-container'), role('on-secondary-container')),
      outlined: c('transparent', role('on-surface-variant'), role('outline-variant')),
      elevated: c(role('surface-container-low'), role('primary'), 'transparent', 1),
      text: c('transparent', role('primary')),
      standard: c('transparent', role('on-surface-variant')),
    } as Record<string, Colors>
  )[variant]!;
  if (!toggle) return off;
  const on = (
    {
      filled: c(role('primary'), role('on-primary')),
      tonal: c(role('secondary'), role('on-secondary')),
      outlined: c(role('inverse-surface'), role('inverse-on-surface'), role('inverse-surface')),
      elevated: c(role('primary'), role('on-primary'), 'transparent', 1),
      text: c('transparent', role('primary')),
      standard: c('transparent', role('primary')),
    } as Record<string, Colors>
  )[variant]!;
  const k = clamp(selected);
  const clear = (x: string) => `color-mix(in srgb, ${x} 0%, transparent)`;
  return {
    bg: off.bg === 'transparent' && on.bg === 'transparent' ? 'transparent' : mix(off.bg === 'transparent' ? clear(on.bg) : off.bg, on.bg, k),
    fg: mix(off.fg, on.fg, k),
    border: off.border === on.border ? off.border : mix(off.border === 'transparent' ? clear(on.border) : off.border, on.border, k),
    shadow: off.shadow,
  };
}
/** A button's corner: round or square, morphing to the other when a toggle is selected, and squeezing when pressed. */
export function buttonCorner(size: Size, shape: string, selected: number, toggle: boolean, pressed: number) {
  const s = SIZES[size],
    half = s.h / 2;
  const from = shape === 'round' ? half : s.square,
    to = shape === 'round' ? s.square : half;
  const r = toggle ? lerp(from, to, selected) : from;
  return Math.max(0, lerp(r, s.pressed, pressed));
}

/** The reset every M3E button starts from (no UA margins, borders or outline; the plain face). */
export const BUTTON_CSS =
  'appearance:none;border-width:0;border-style:solid;margin:0;padding:0;outline:none;cursor:pointer;display:inline-flex;align-items:center;justify-content:center;box-sizing:border-box;white-space:nowrap;flex-shrink:0;position:relative;font-family:var(--md-sys-typeface-plain);user-select:none;-webkit-tap-highlight-color:transparent;';

type Child = Node | string | number | false | null | undefined | Child[];
/** An element with a style (an object of CSS properties, or a string) and children. */
export function el(tag: string, attrs: Record<string, unknown> = {}, ...children: Child[]): HTMLElement {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v === undefined || v === null || v === false) continue;
    if (k === 'style') {
      if (typeof v === 'string') e.style.cssText = v;
      else for (const [p, x] of Object.entries(v as Record<string, unknown>)) if (x !== undefined && x !== '') setStyle(e, p, x);
    } else e.setAttribute(k, String(v));
  }
  append(e, children);
  return e;
}
const PX =
  /^(width|height|min-?(width|height)|max-?(width|height)|gap|top|left|right|bottom|border-?radius|padding(-?(inline|block|left|right|top|bottom))?|margin(-?(left|right|top|bottom))?|font-?size|flex-?basis)$/i;
function setStyle(e: HTMLElement, p: string, x: unknown) {
  const css = p.replace(/[A-Z]/g, (m) => '-' + m.toLowerCase());
  e.style.setProperty(css, typeof x === 'number' && PX.test(p) ? `${x}px` : String(x));
}
function append(e: Node, c: Child) {
  if (c === null || c === undefined || c === false) return;
  if (Array.isArray(c)) c.forEach((x) => append(e, x));
  else e.appendChild(typeof c === 'object' ? c : document.createTextNode(String(c)));
}

/** A Lucide icon as Lucide draws it: a 24 × 24 stroke drawing scaled to `size`, in `color`. */
export function icon(
  name: string | undefined,
  size = 24,
  color = 'currentColor',
  style: Record<string, unknown> = {},
  strokeWidth?: number,
): SVGSVGElement | null {
  if (!name) return null;
  const nodes = ICONS[name] ?? ICONS[ALIASES[name] ?? ''];
  if (!nodes) return null;
  const NS = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(NS, 'svg');
  const a: Record<string, string> = {
    xmlns: NS,
    width: String(size),
    height: String(size),
    viewBox: '0 0 24 24',
    fill: 'none',
    stroke: tokenCss(color),
    'stroke-width': String(strokeWidth ?? (size >= 32 ? 2.25 : 2)),
    'stroke-linecap': 'round',
    'stroke-linejoin': 'round',
    class: `lucide lucide-${name}`,
    'aria-hidden': 'true',
  };
  for (const [k, v] of Object.entries(a)) svg.setAttribute(k, v);
  svg.style.flex = 'none';
  for (const [p, x] of Object.entries(style)) setStyle(svg as unknown as HTMLElement, p, x);
  for (const [tag, attrs] of nodes) {
    const n = document.createElementNS(NS, tag);
    for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v);
    svg.appendChild(n);
  }
  return svg;
}

/**
 * Draws a component's face into its element: centred in the layer's box when the layer has one, the box's size when
 * it has none, as the kit's inline-block elements were.
 */
export function show(host: HTMLElement, face: Node) {
  if (!host.dataset.m3e) {
    host.dataset.m3e = '1';
    host.style.display = 'flex';
    host.style.alignItems = 'center';
    host.style.justifyContent = 'center';
  }
  host.replaceChildren(face);
}
