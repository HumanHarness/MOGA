// Shared by every kumomado component (each folder keeps its own copy so it builds alone; keep the copies the same).
// Colours and type follow kumomado.com: a black ground, white words, the purple #6D47FE and its lighter tints.
export type Ctx = {
  width: number;
  height: number;
  duration: number;
  fps: number;
  frame: number;
  theme: string;
  ease: (ease: unknown, s: number, dur?: number) => number;
  token: (name: string) => string;
};

export const C = {
  ground: '#000000',
  card: '#1c1c22',
  card2: '#26262c',
  line: '#2e2e36',
  ink: '#f5f5f7',
  mute: '#8e8e93',
  dim: '#44444c',
  purple: '#6d47fe',
  purple2: '#9b82ff',
  purple3: '#c9bbff',
  green: '#30d158',
  orange: '#ff9f0a',
  red: '#ff453a',
  paper: '#ffffff',
  paperInk: '#1d1d1f',
  paperLine: '#d1d1d6',
  paperMute: '#86868b',
  blue: '#0a84ff',
};
export const FONT = "'Google Sans Flex Variable', 'Noto Sans SC', 'Noto Sans CJK SC', 'PingFang SC', system-ui, sans-serif";
export const GRAD = `linear-gradient(100deg, ${C.purple2} 0%, ${C.purple3} 55%, #e6dfff 100%)`;

export const clamp = (x: number, a = 0, b = 1) => Math.min(b, Math.max(a, x));
export const mix = (a: number, b: number, k: number) => a + (b - a) * k;
/** Something arriving: quick start, long soft landing. */
export const out = (k: number, p = 3) => 1 - Math.pow(1 - clamp(k), p);
export const inOut = (k: number) => {
  k = clamp(k);
  return k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2;
};
/** A spring from 0 to 1 over about `dur` seconds, swinging a little past (bounce 0..0.5). */
export const spring = (s: number, dur = 0.7, bounce = 0.2) => {
  if (s <= 0) return 0;
  const k = s / dur;
  if (k > 3) return 1;
  return 1 - Math.exp(-5.5 * k) * Math.cos(k * (1.2 + 9 * bounce));
};
/** 0 → 1 over [a, a + d] on an ease-out. */
export const ramp = (t: number, a: number, d: number, p = 3) => (d <= 0 ? (t >= a ? 1 : 0) : out((t - a) / d, p));

export function h(tag: string, cls = '', ...kids: (Node | string)[]): HTMLElement {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  for (const k of kids) e.append(k);
  return e;
}
export function svg(markup: string, cls = ''): SVGSVGElement {
  const d = document.createElement('div');
  d.innerHTML = markup.trim();
  const s = d.firstElementChild as SVGSVGElement;
  if (cls) s.setAttribute('class', cls);
  return s;
}
const last = new WeakMap<Element, Record<string, string>>();
/** Sets a style property only when it changed (cheap to call every frame). */
export function set(e: Element, prop: string, v: string | number) {
  const val = String(v);
  let m = last.get(e);
  if (!m) last.set(e, (m = {}));
  if (m[prop] === val) return;
  m[prop] = val;
  (e as HTMLElement).style.setProperty(prop, val);
}
export function text(e: Element, s: string) {
  if (e.textContent !== s) e.textContent = s;
}
/** How many characters of `s` are typed at t: one every 1/cps seconds from `at`. */
export const typedCount = (t: number, at: number, cps: number, n: number) => (t < at ? 0 : Math.min(n, Math.floor((t - at) * cps) + 1));
/** The caret: solid while typing, then on for half of every 1.06 s. */
export const caretOn = (t: number, typingFrom: number, typingTo: number) =>
  t >= typingFrom - 0.001 && t <= typingTo + 0.12 ? true : Math.floor((t - typingTo) / 0.53) % 2 === 0;

/** The kumomado mark: a purple rounded square with the white cloud and its slot. */
export const MARK = `<svg viewBox="0 0 100 100" xmlns="http://www.w3.org/2000/svg">
  <defs><linearGradient id="kmg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#8a6bff"/><stop offset="1" stop-color="#6d47fe"/></linearGradient></defs>
  <rect x="0" y="0" width="100" height="100" rx="23" fill="url(#kmg)"/>
  <path d="M30 70 C21 70 16 64 16 57 C16 50 22 45 29 45 C31 33 40 25 50 25 C60 25 69 33 71 45 C78 45 84 50 84 57 C84 64 79 70 70 70 Z" fill="#fff"/>
  <rect x="32" y="53" width="36" height="8" rx="4" fill="#6d47fe"/>
</svg>`;

export const BASE = (tag: string) => `
  ${tag} { display: block; position: relative; width: 100%; height: 100%; font-family: ${FONT}; color: ${C.ink};
    -webkit-font-smoothing: antialiased; letter-spacing: -0.01em; }
  ${tag} * { box-sizing: border-box; }
  ${tag} .abs { position: absolute; }
`;
