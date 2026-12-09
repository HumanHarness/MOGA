// The kit a component's frame script gets: plain maths, no DOM, no clock, no imports, so the same file runs in the
// engine's embedded JS (QuickJS) and in a page. Colours go in and out as CSS strings ('#rrggbb', 'rgba(…)', 'transparent').

export const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
export const lerp = (a, b, k) => a + (b - a) * k;

/** A spring from 0 to 1 after t seconds: a damped harmonic oscillator (stiffness, damping ratio below 1 swings past). */
export function spring(t, stiffness = 200, damping = 0.6) {
  if (t <= 0) return 0;
  const w = Math.sqrt(stiffness),
    z = Math.min(damping, 0.999);
  const wd = w * Math.sqrt(1 - z * z);
  return 1 - Math.exp(-z * w * t) * (Math.cos(wd * t) + ((z * w) / wd) * Math.sin(wd * t));
}

// ---- colours
function parse(c) {
  if (!c || c === 'transparent') return [0, 0, 0, 0];
  if (c[0] === '#') {
    const h = c.length === 4 ? c.slice(1).replace(/./g, '$&$&') : c.slice(1);
    return [
      parseInt(h.slice(0, 2), 16) / 255,
      parseInt(h.slice(2, 4), 16) / 255,
      parseInt(h.slice(4, 6), 16) / 255,
      h.length >= 8 ? parseInt(h.slice(6, 8), 16) / 255 : 1,
    ];
  }
  const m = /rgba?\(([^)]*)\)/.exec(c);
  if (m) {
    const v = m[1]
      .split(/[ ,/]+/)
      .filter(Boolean)
      .map(Number);
    return [v[0] / 255, v[1] / 255, v[2] / 255, v[3] ?? 1];
  }
  return [0, 0, 0, 1];
}
const css = ([r, g, b, a]) => `rgba(${Math.round(clamp(r) * 255)}, ${Math.round(clamp(g) * 255)}, ${Math.round(clamp(b) * 255)}, ${+clamp(a).toFixed(4)})`;
const lin = (x) => (x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4);
const gam = (x) => (x <= 0.0031308 ? 12.92 * x : 1.055 * x ** (1 / 2.4) - 0.055);
function toLab([r, g, b]) {
  [r, g, b] = [lin(r), lin(g), lin(b)];
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b),
    m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b),
    s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ];
}
function fromLab([L, A, B]) {
  const l = (L + 0.3963377774 * A + 0.2158037573 * B) ** 3,
    m = (L - 0.1055613458 * A - 0.0638541728 * B) ** 3,
    s = (L - 0.0894841775 * A - 1.291485548 * B) ** 3;
  return [
    gam(4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s),
    gam(-1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s),
    gam(-0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s),
  ];
}
/** CSS color-mix(in oklab, a, b k): k of the way from a to b, alpha premultiplied as CSS mixes it. */
export function mix(a, b, k) {
  const A = parse(a),
    B = parse(b);
  k = clamp(k);
  if (k <= 0) return a;
  if (k >= 1) return b;
  const al = lerp(A[3], B[3], k);
  if (al <= 0) return 'transparent';
  // a fully transparent end takes the other's hue (CSS: missing components)
  const la = A[3] > 0 ? toLab(A) : toLab(B),
    lb = B[3] > 0 ? toLab(B) : toLab(A);
  const p = [0, 1, 2].map((i) => lerp(la[i] * A[3], lb[i] * B[3], k) / al);
  return css([...fromLab(p), al]);
}
/** CSS color-mix(in srgb, top k, under): a state layer of `top` at k over `under`. */
export function over(under, top, k) {
  const U = parse(under),
    T = parse(top);
  k = clamp(k);
  const al = lerp(U[3], T[3], k);
  if (al <= 0) return 'transparent';
  return css([0, 1, 2].map((i) => lerp(U[i] * U[3], T[i] * T[3], k) / al).concat(al));
}
/** `c` at alpha a (CSS: color-mix(in srgb, c a×100%, transparent)). */
export const alpha = (c, a) => {
  const C = parse(c);
  return css([C[0], C[1], C[2], C[3] * a]);
};

// ---- M3 Expressive
export const m3e = {
  /** Button sizes: height, padding, icon, gap, type role, corner when square / pressed, narrow and wide widths, outline. */
  sizes: {
    xs: { h: 32, pad: 12, icon: 20, gap: 4, type: 'label-large', square: 12, pressed: 8, narrow: 28, wide: 40, outline: 1 },
    s: { h: 40, pad: 16, icon: 20, gap: 8, type: 'label-large', square: 12, pressed: 8, narrow: 32, wide: 52, outline: 1 },
    m: { h: 56, pad: 24, icon: 24, gap: 8, type: 'title-medium', square: 16, pressed: 12, narrow: 48, wide: 72, outline: 1 },
    l: { h: 96, pad: 48, icon: 32, gap: 12, type: 'headline-small', square: 28, pressed: 16, narrow: 64, wide: 128, outline: 2 },
    xl: { h: 136, pad: 64, icon: 40, gap: 16, type: 'headline-large', square: 28, pressed: 16, narrow: 104, wide: 184, outline: 3 },
  },
  /** A button's colours (bg, fg, border, shadow) for its variant, `selected` of the way to on when a toggle. `role` gives a scheme colour. */
  buttonColors(variant, selected, toggle, role) {
    const c = (bg, fg, border = 'transparent', shadow = 0) => ({ bg, fg, border, shadow });
    const R = role;
    const off = {
      filled: toggle ? c(R('surface-container'), R('on-surface-variant')) : c(R('primary'), R('on-primary')),
      tonal: c(R('secondary-container'), R('on-secondary-container')),
      outlined: c('transparent', R('on-surface-variant'), R('outline-variant')),
      elevated: c(R('surface-container-low'), R('primary'), 'transparent', 1),
      text: c('transparent', R('primary')),
      standard: c('transparent', R('on-surface-variant')),
    }[variant];
    if (!toggle) return off;
    const on = {
      filled: c(R('primary'), R('on-primary')),
      tonal: c(R('secondary'), R('on-secondary')),
      outlined: c(R('inverse-surface'), R('inverse-on-surface'), R('inverse-surface')),
      elevated: c(R('primary'), R('on-primary'), 'transparent', 1),
      text: c('transparent', R('primary')),
      standard: c('transparent', R('primary')),
    }[variant];
    const k = clamp(selected);
    const clear = (x) => alpha(x, 0);
    return {
      bg: off.bg === 'transparent' && on.bg === 'transparent' ? 'transparent' : mix(off.bg === 'transparent' ? clear(on.bg) : off.bg, on.bg, k),
      fg: mix(off.fg, on.fg, k),
      border: off.border === on.border ? off.border : mix(off.border === 'transparent' ? clear(on.border) : off.border, on.border, k),
      shadow: off.shadow,
    };
  },
  /** The elevation levels' shadows (m3e.css --md-sys-elevation-level<n>): [dx, dy, blur, spread, colour] each. */
  elevation: [
    [],
    [
      [0, 1, 2, 0, '#0000004d'],
      [0, 1, 3, 1, '#00000026'],
    ],
  ],
  /** A button's corner: round or square, morphing to the other when a toggle is selected, squeezing when pressed. */
  buttonCorner(size, shape, selected, toggle, pressed) {
    const s = m3e.sizes[size],
      half = s.h / 2;
    const from = shape === 'round' ? half : s.square,
      to = shape === 'round' ? s.square : half;
    const r = toggle ? lerp(from, to, selected) : from;
    return Math.max(0, lerp(r, s.pressed, pressed));
  },
};
