// Vibe video · MOGA promo: every right-hand panel, the opening wall, the chapter mark and the logo, drawn on a canvas
// from time alone (seek mode), so any frame renders the same in any order. A code element mounts one part:
//   <canvas></canvas><script type="module">import { mount } from '/media/vv.js'; mount('wall');</script>
// Colours come from the composition's M3 Expressive tokens (MOGA_CODE.colors), so a new seed or theme recolours it.

const M = window.MOGA_CODE;
const W = M.width, H = M.height;
const tok = (n, f) => M.colors?.[`md.sys.color.${n}`] ?? f;
const C = {
  bg: tok('surface', '#121318'),
  low: tok('surface-container-low', '#1a1b21'),
  mid: tok('surface-container', '#1e1f25'),
  high: tok('surface-container-high', '#292a2f'),
  top: tok('surface-container-highest', '#33343a'),
  on: tok('on-surface', '#e3e2e9'),
  dim: tok('on-surface-variant', '#c5c6d0'),
  line: tok('outline-variant', '#45464f'),
  pri: tok('primary', '#b4c5ff'),
  onPri: tok('on-primary', '#1a2d60'),
  priC: tok('primary-container', '#334478'),
  onPriC: tok('on-primary-container', '#dbe1ff'),
  ter: tok('tertiary', '#e0b6f0'),
  terC: tok('tertiary-container', '#5c3d6b'),
  err: tok('error', '#ffb4ab'),
};
const SANS = `"Google Sans Flex", "Google Sans", "Noto Sans CJK SC", "PingFang SC", sans-serif`;
const MONO = `"JetBrains Mono", "SF Mono", "Noto Sans Mono CJK SC", monospace`;
const SERIF = `"Noto Serif CJK SC", "Songti SC", Georgia, serif`;

// ---------- time ----------
export const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
export const sub = (t, a, b) => clamp((t - a) / (b - a));
export const mix = (a, b, s) => a + (b - a) * s;
const outCubic = (s) => 1 - Math.pow(1 - s, 3);
const outQuint = (s) => 1 - Math.pow(1 - s, 5);
const inOut = (s) => (s < 0.5 ? 4 * s * s * s : 1 - Math.pow(-2 * s + 2, 3) / 2);
const inCubic = (s) => s * s * s;
/** A damped spring from 0 to 1 over `dur` seconds after `at`: one small overshoot, then it settles (M3E's spatial feel). */
const spring = (t, at, dur = 0.6, zeta = 0.62) => {
  const x = t - at;
  if (x <= 0) return 0;
  const w = 7.2 / dur, wd = w * Math.sqrt(1 - zeta * zeta);
  return 1 - Math.exp(-zeta * w * x) * (Math.cos(wd * x) + ((zeta * w) / wd) * Math.sin(wd * x));
};
const hash = (i) => {
  const x = Math.sin(i * 127.1 + 311.7) * 43758.5453;
  return x - Math.floor(x);
};

// ---------- media ----------
const imgs = new Map();
const load = (src) => {
  if (!imgs.has(src))
    imgs.set(
      src,
      new Promise((res) => {
        const im = new Image();
        im.onload = () => res(im);
        im.onerror = () => res(null);
        im.src = src;
      }),
    );
  return imgs.get(src);
};
const got = new Map();
async function need(list) {
  await Promise.all(list.map(async (s) => got.set(s, await load(s))));
}
const I = (s) => got.get(s);
let SHAPES = null;
async function needShapes() {
  if (!SHAPES) SHAPES = await (await fetch('/media/m3e-shapes.json')).json();
}

// ---------- drawing ----------
let g;
function rr(x, y, w, h, r) {
  r = Math.min(r, w / 2, h / 2);
  g.beginPath();
  g.roundRect(x, y, w, h, r);
}
/** A picture filling a box like object-fit: cover, pushed in by `zoom` and panned by (px, py) in -1..1. */
function cover(im, x, y, w, h, zoom = 1, px = 0, py = 0) {
  if (!im) {
    g.fillStyle = C.high;
    g.fillRect(x, y, w, h);
    return;
  }
  const s = Math.max(w / im.width, h / im.height) * zoom;
  const dw = im.width * s, dh = im.height * s;
  g.drawImage(im, x + (w - dw) / 2 + (px * (dw - w)) / 2, y + (h - dh) / 2 + (py * (dh - h)) / 2, dw, dh);
}
function text(s, x, y, size, color, o = {}) {
  g.font = `${o.italic ? 'italic ' : ''}${o.weight ?? 500} ${size}px ${o.font ?? SANS}`;
  g.fillStyle = color;
  g.textAlign = o.align ?? 'left';
  g.textBaseline = o.base ?? 'alphabetic';
  if (o.spacing) g.letterSpacing = `${o.spacing}px`;
  g.fillText(s, x, y);
  g.letterSpacing = '0px';
}
function shadow(on, blur = 40, y = 18, a = 0.45) {
  g.shadowColor = on ? `rgba(0,0,0,${a})` : 'transparent';
  g.shadowBlur = on ? blur : 0;
  g.shadowOffsetY = on ? y : 0;
}
/** An M3E shape (120 points in 0..1) morphed from `a` to `b` by s, centred at (cx, cy), `size` across, turned `deg`. */
function shapePath(a, b, s, cx, cy, size, deg = 0) {
  const A = SHAPES[a], B = SHAPES[b] ?? A;
  const r = (deg * Math.PI) / 180, c = Math.cos(r), n = Math.sin(r);
  g.beginPath();
  for (let i = 0; i < A.length; i += 2) {
    const x = (mix(A[i], B[i], s) - 0.5) * size, y = (mix(A[i + 1], B[i + 1], s) - 0.5) * size;
    const X = cx + x * c - y * n, Y = cy + x * n + y * c;
    i ? g.lineTo(X, Y) : g.moveTo(X, Y);
  }
  g.closePath();
}
/** The MOGA mark: the soft-burst on its rounded tile. */
function mark(cx, cy, size, alpha = 1, deg = 0, shape = ['soft-burst', 'soft-burst', 0]) {
  g.save();
  g.globalAlpha *= alpha;
  rr(cx - size / 2, cy - size / 2, size, size, size * 0.3);
  g.fillStyle = C.priC;
  g.fill();
  shapePath(shape[0], shape[1], shape[2], cx, cy, size * 0.62, deg);
  g.fillStyle = C.onPriC;
  g.fill();
  g.restore();
}
function caption(s, x, y, a = 1) {
  g.save();
  g.globalAlpha *= a;
  text(s, x, y, 22, C.dim, { weight: 500 });
  g.restore();
}
function pointer(x, y, press = 0, a = 1) {
  g.save();
  g.globalAlpha *= a;
  g.translate(x, y);
  const k = 1 - 0.18 * press;
  g.scale(k, k);
  g.beginPath();
  g.moveTo(0, 0);
  g.lineTo(0, 30);
  g.lineTo(8, 23);
  g.lineTo(14, 36);
  g.lineTo(19, 34);
  g.lineTo(13, 21);
  g.lineTo(23, 21);
  g.closePath();
  shadow(true, 10, 4, 0.5);
  g.fillStyle = '#fff';
  g.fill();
  shadow(false);
  g.lineWidth = 2;
  g.strokeStyle = '#111';
  g.stroke();
  g.restore();
}
/** A hand-drawn loop around a box, drawn on over s (0..1): the Studio's "circle what is off". */
function scribble(cx, cy, rx, ry, s, color = C.pri, wid = 5) {
  if (s <= 0) return;
  g.save();
  g.strokeStyle = color;
  g.lineWidth = wid;
  g.lineCap = 'round';
  g.beginPath();
  const n = 90, end = Math.floor(n * 1.12 * s);
  for (let i = 0; i <= end; i++) {
    const a = -2.3 + (i / n) * Math.PI * 2;
    const wob = 1 + 0.035 * Math.sin(i * 0.37) + 0.06 * (i / n);
    const X = cx + Math.cos(a) * rx * wob, Y = cy + Math.sin(a) * ry * wob;
    i ? g.lineTo(X, Y) : g.moveTo(X, Y);
  }
  g.stroke();
  g.restore();
}
function chip(s, x, y, o = {}) {
  g.font = `${o.weight ?? 600} ${o.size ?? 22}px ${o.font ?? SANS}`;
  const w = g.measureText(s).width + (o.pad ?? 18) * 2 + (o.icon ? 26 : 0), h = (o.size ?? 22) * 1.9;
  const X = o.align === 'center' ? x - w / 2 : o.align === 'right' ? x - w : x;
  rr(X, y - h / 2, w, h, h / 2);
  g.fillStyle = o.bg ?? C.priC;
  g.fill();
  if (o.icon) text(o.icon, X + (o.pad ?? 18), y + 1, o.size ?? 22, o.fg ?? C.onPriC, { base: 'middle', weight: 700 });
  text(s, X + (o.pad ?? 18) + (o.icon ? 26 : 0), y + 1, o.size ?? 22, o.fg ?? C.onPriC, { base: 'middle', weight: o.weight ?? 600, font: o.font });
  return w;
}

// ---------- the parts ----------
const P = (n) => `/media/photos/p${n}.jpg`;
const S = (n) => `/media/stills/${n}.jpg`;

// The opening wall: rows of finished films drifting past, one circled, then everything dims under the title.
const WALL = [
  S('launch-showcase-414-dark'), P(1079), S('data-motion-showcase-387-dark'), S('footage-chrome-rings-90-dark'), P(1022),
  S('product-ui-showcase-454-light'), S('kinetic-type-showcase-146-dark'), P(1069), S('industrial-ui-pv-5520-dark'),
  S('backgrounds-showcase-207-light'), P(1015), S('callouts-showcase-517-dark'), S('footage-glass-blobs-90-dark'),
  P(158), S('data-motion-showcase-774-dark'), S('product-ui-showcase-1362-dark'), P(1042), S('launch-showcase-207-dark'),
  S('industrial-ui-pv-2760-light'), P(274), S('footage-water-caustics-90-dark'), S('data-motion-showcase-903-dark'),
  P(1082), S('kinetic-type-showcase-438-dark'), S('code-code-72-dark'), P(56), S('transitions-showcase-523-light'),
  S('footage-bokeh-night-90-dark'), P(1080), S('sample-moga-promo-3600-dark'), S('industrial-ui-pv-8280-dark'), P(39),
  S('data-motion-showcase-516-dark'), S('product-ui-showcase-227-light'), P(1067), S('backgrounds-showcase-723-light'),
  S('footage-leaf-shadows-90-dark'), P(304), S('launch-showcase-495-light'), S('depth-depth-240-dark'), P(1048),
  S('industrial-ui-pv-1380-light'), S('footage-paper-light-210-dark'), P(96), S('callouts-showcase-827-dark'), P(1039),
];
async function wall() {
  await need(WALL);
  const tw = 300, th = 169, gap = 14, rows = 7;
  return (t) => {
    g.fillStyle = C.bg;
    g.fillRect(0, 0, W, H);
    const zoom = mix(1.1, 1.0, outCubic(sub(t, 0, 5.5)));
    g.save();
    g.translate(W / 2, H / 2);
    g.scale(zoom, zoom);
    g.rotate(-0.035);
    g.translate(-W / 2, -H / 2);
    let k = 0, circled = null;
    for (let r = 0; r < rows; r++) {
      const dir = r % 2 ? 1 : -1, speed = 26 + 14 * hash(r);
      const y = H / 2 + (r - (rows - 1) / 2) * (th + gap) - th / 2;
      const off = ((dir * speed * t + r * 97) % (tw + gap)) - (tw + gap);
      for (let c = -1; c < 8; c++, k++) {
        const x = off + c * (tw + gap) - 60;
        const src = WALL[(r * 7 + c + 7) % WALL.length];
        // each tile lands a little after the last: a ripple out from the centre
        const d = Math.hypot(x + tw / 2 - W / 2, y + th / 2 - H / 2) / 900;
        const s = clamp(spring(t, 0.05 + d * 0.55, 0.7));
        g.save();
        g.globalAlpha = clamp(s * 1.4);
        const sc = 0.86 + 0.14 * s;
        g.translate(x + tw / 2, y + th / 2);
        g.scale(sc, sc);
        rr(-tw / 2, -th / 2, tw, th, 14);
        g.clip();
        cover(I(src), -tw / 2, -th / 2, tw, th, 1.04 + 0.04 * hash(k), Math.sin(t * 0.3 + k) * 0.5);
        g.restore();
        if (r === 3 && c === 4) circled = { x: x + tw / 2, y: y + th / 2 };
      }
    }
    // circle what is off: the Studio's gesture, on one film in the wall
    if (circled) {
      const s = inOut(sub(t, 1.0, 1.65));
      g.save();
      g.globalAlpha = 1 - sub(t, 2.6, 2.95);
      scribble(circled.x, circled.y, tw * 0.62, th * 0.7, s, C.pri, 6);
      g.restore();
      const a = sub(t, 1.55, 1.8) * (1 - sub(t, 2.6, 2.95));
      if (a > 0) {
        g.save();
        g.globalAlpha = a;
        const y = circled.y - th * 0.78 - 10 * (1 - outCubic(sub(t, 1.55, 1.9)));
        chip('卡片弹得太厉害', circled.x, y, { align: 'center', size: 24, bg: C.pri, fg: C.onPri, icon: '✎' });
        g.restore();
      }
    }
    g.restore();
    // dim under the title, darker at the edges
    const dim = inOut(sub(t, 2.2, 3.1));
    g.fillStyle = `rgba(8,9,12,${0.74 * dim})`;
    g.fillRect(0, 0, W, H);
    const v = g.createRadialGradient(W / 2, H / 2, 200, W / 2, H / 2, 1150);
    v.addColorStop(0, 'rgba(0,0,0,0)');
    v.addColorStop(1, `rgba(0,0,0,${0.55 + 0.3 * dim})`);
    g.fillStyle = v;
    g.fillRect(0, 0, W, H);
    // gone into the ground at the cut
    const out = sub(t, 5.75, 6.5);
    if (out > 0) {
      g.fillStyle = C.bg;
      g.globalAlpha = inOut(out);
      g.fillRect(0, 0, W, H);
      g.globalAlpha = 1;
    }
  };
}

// A soft ground for the chapters: the surface with two slow glows in the primary and tertiary colours.
async function ground() {
  return (t) => {
    g.fillStyle = C.bg;
    g.fillRect(0, 0, W, H);
    const glow = (x, y, r, col, a) => {
      const gr = g.createRadialGradient(x, y, 0, x, y, r);
      gr.addColorStop(0, col);
      gr.addColorStop(1, 'transparent');
      g.globalAlpha = a;
      g.fillStyle = gr;
      g.fillRect(0, 0, W, H);
      g.globalAlpha = 1;
    };
    glow(1500 + 120 * Math.sin(t * 0.15), 300 + 60 * Math.cos(t * 0.2), 900, C.priC, 0.35);
    glow(300 + 80 * Math.cos(t * 0.11), 900, 800, C.terC, 0.22);
  };
}

// The chapter mark above "01 / 04": the soft-burst morphing to the next M3E shape at each chapter, holding its number.
const CH_SHAPES = ['soft-burst', 'cookie-9', 'pentagon', 'sunny', 'cookie-4'];
async function chapters() {
  await needShapes();
  // chapter starts, in this element's time (it starts at 6.5 s)
  const at = [0, 6.5, 13, 19.5];
  return (t) => {
    g.clearRect(0, 0, W, H);
    let i = 0;
    for (let k = 0; k < at.length; k++) if (t >= at[k] - 0.25) i = k;
    const s = spring(t, at[i] - 0.25, 0.7);
    const from = CH_SHAPES[Math.max(0, i - 1)], to = CH_SHAPES[i];
    const grow = i === 0 ? spring(t, 0.15, 0.7) : 1;
    const cx = W / 2, cy = H / 2, size = W * 0.92 * grow;
    shapePath(i === 0 ? to : from, to, i === 0 ? 1 : clamp(s), cx, cy, size, i * 36 * clamp(s) + (i - 1) * 36 + t * 6);
    g.fillStyle = C.priC;
    g.fill();
    const n = `0${i + 1}`;
    g.save();
    g.globalAlpha = clamp(i === 0 ? sub(t, 0.3, 0.6) : 1);
    const pop = i === 0 ? 1 : 0.7 + 0.3 * clamp(spring(t, at[i], 0.5));
    g.translate(cx, cy + W * 0.02);
    g.scale(pop, pop);
    text(n, 0, 0, W * 0.34, C.onPriC, { align: 'center', base: 'middle', weight: 700 });
    g.restore();
  };
}

// Brand corner, as flowith keeps its logo top right: the MOGA mark and name.
async function brand() {
  await needShapes();
  return (t) => {
    g.clearRect(0, 0, W, H);
    const a = sub(t, 0, 0.6);
    mark(H / 2, H / 2, H * 0.9, a, t * 4);
    g.globalAlpha = a;
    text('MOGA', H * 1.15, H * 0.67, H * 0.62, C.on, { weight: 700, spacing: 1 });
    g.globalAlpha = 1;
  };
}

// 01 · Launch films: three portrait cards, each a different kind of launch piece.
async function launch() {
  await need([P(1079), P(1067), S('product-ui-showcase-454-dark')]);
  const cw = 330, ch = 586, gap = 40;
  return (t) => {
    g.clearRect(0, 0, W, H);
    const x0 = (W - (3 * cw + 2 * gap)) / 2, y0 = 20;
    const caps = ['发布会开场', 'App 上线演示', '倒计时海报'];
    for (let i = 0; i < 3; i++) {
      const s = spring(t, 0.15 + i * 0.12, 0.7);
      const x = x0 + i * (cw + gap), y = y0 + 60 * (1 - s);
      g.save();
      g.globalAlpha = clamp(s * 1.3);
      shadow(true);
      rr(x, y, cw, ch, 26);
      g.fillStyle = C.mid;
      g.fill();
      shadow(false);
      g.save();
      rr(x, y, cw, ch, 26);
      g.clip();
      if (i === 0) {
        cover(I(P(1079)), x, y, cw, ch, 1.25 - 0.12 * sub(t, 0, 6.5), 0, 0);
        const gr = g.createLinearGradient(0, y + ch * 0.4, 0, y + ch);
        gr.addColorStop(0, 'rgba(0,0,0,0)');
        gr.addColorStop(1, 'rgba(0,0,0,.85)');
        g.fillStyle = gr;
        g.fillRect(x, y, cw, ch);
        chip('LAUNCH · 12.18', x + 24, y + 40, { size: 16, bg: 'rgba(255,255,255,.16)', fg: '#fff' });
        const words = ['Ship', 'it', 'today.'];
        words.forEach((w, k) => {
          const q = outQuint(sub(t, 1.0 + k * 0.22, 1.6 + k * 0.22));
          g.save();
          g.globalAlpha = q;
          text(w, x + 26, y + ch - 150 + k * 52 + 30 * (1 - q), 52, '#fff', { weight: 700 });
          g.restore();
        });
      } else if (i === 1) {
        g.fillStyle = C.high;
        g.fillRect(x, y, cw, ch);
        // a phone, drawn as shapes, the app inside it scrolling
        const pw = 236, ph = 480, px = x + (cw - pw) / 2, py = y + 52 + 20 * (1 - outCubic(sub(t, 0.4, 1.2)));
        rr(px, py, pw, ph, 40);
        g.fillStyle = '#0b0b0d';
        g.fill();
        g.save();
        rr(px + 9, py + 9, pw - 18, ph - 18, 32);
        g.clip();
        const scroll = 120 * inOut(sub(t, 2.2, 3.6));
        cover(I(S('product-ui-showcase-454-dark')), px - 250, py - 40 - scroll, pw + 500, ph + 300, 1, 0, 0);
        g.restore();
        rr(px + pw / 2 - 40, py + 18, 80, 22, 11);
        g.fillStyle = '#000';
        g.fill();
        // a notification drops in on the beat
        const n = spring(t, 1.6, 0.55);
        if (n > 0) {
          g.save();
          g.globalAlpha = clamp(n * 1.5);
          const ny = py + 60 + 40 * (1 - n);
          rr(px + 16, ny, pw - 32, 64, 18);
          g.fillStyle = 'rgba(245,245,250,.96)';
          g.fill();
          rr(px + 28, ny + 14, 36, 36, 10);
          g.fillStyle = C.priC;
          g.fill();
          text('新版本已上线', px + 76, ny + 30, 16, '#111', { weight: 700 });
          text('点开看看改了什么', px + 76, ny + 51, 14, '#555', { weight: 500 });
          g.restore();
        }
      } else {
        cover(I(P(1067)), x, y, cw, ch, 1.15, 0.3 * Math.sin(t * 0.2), 0);
        g.fillStyle = 'rgba(10,10,16,.55)';
        g.fillRect(x, y, cw, ch);
        // 3 → 2 → 1, each number springing in with the ring closing around it
        const step = clamp(Math.floor((t - 0.8) / 1.3), 0, 3);
        const n = ['3', '2', '1', 'GO'][step];
        const local = t - 0.8 - step * 1.3;
        const cx = x + cw / 2, cy = y + ch / 2 - 20, R = 110;
        g.lineWidth = 10;
        g.strokeStyle = 'rgba(255,255,255,.18)';
        g.beginPath();
        g.arc(cx, cy, R, 0, Math.PI * 2);
        g.stroke();
        g.strokeStyle = C.pri;
        g.lineCap = 'round';
        g.beginPath();
        g.arc(cx, cy, R, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * clamp(t < 0.8 ? 0 : step >= 3 ? 1 : local / 1.3));
        g.stroke();
        const p = spring(local, 0, 0.45);
        g.save();
        g.translate(cx, cy);
        g.scale(0.6 + 0.4 * p, 0.6 + 0.4 * p);
        g.globalAlpha = clamp(p * 2) * sub(t, 0.6, 0.9);
        text(n, 0, 8, n === 'GO' ? 84 : 120, '#fff', { align: 'center', base: 'middle', weight: 700 });
        g.restore();
        text('DAYS TO LAUNCH', cx, y + ch - 70, 18, 'rgba(255,255,255,.75)', { align: 'center', weight: 600, spacing: 3 });
      }
      g.restore();
      caption(caps[i], x + 4, y + ch + 46, clamp(s));
      g.restore();
    }
  };
}

// 02 · Data motion: a split-flap board counting up, then a bar chart growing out of it.
async function data() {
  const digits = 6;
  return (t) => {
    g.clearRect(0, 0, W, H);
    const pw = 1160, ph = 640, px = (W - pw) / 2, py = 10;
    const s = spring(t, 0.1, 0.7);
    g.save();
    g.globalAlpha = clamp(s * 1.3);
    g.translate(0, 50 * (1 - s));
    shadow(true);
    rr(px, py, pw, ph, 28);
    const bgr = g.createLinearGradient(0, py, 0, py + ph);
    bgr.addColorStop(0, '#eceef3');
    bgr.addColorStop(1, '#d9dce4');
    g.fillStyle = bgr;
    g.fill();
    shadow(false);
    text('DATA · 示例数据', px + pw - 36, py + 46, 18, '#5b5f6b', { align: 'right', weight: 600, font: MONO });
    // the flap board: a number that counts up, each digit flipping on its own
    const board = 1 - inOut(sub(t, 3.4, 4.2));
    const target = 128460, v = Math.round(target * outQuint(sub(t, 0.5, 2.8)));
    const str = v.toLocaleString('en-US').padStart(7, ' ');
    const bw = 900 * mix(0.55, 1, board), bh = 250 * mix(0.55, 1, board);
    const bx = px + (pw - bw) / 2, by = mix(py + 50, py + (ph - bh) / 2 - 20, board);
    rr(bx, by, bw, bh, 20);
    g.fillStyle = '#1c1d22';
    g.fill();
    const cells = str.length, cwid = (bw - 40) / cells;
    for (let i = 0; i < cells; i++) {
      const cx = bx + 20 + i * cwid, ch = str[i];
      rr(cx + 6, by + 18, cwid - 12, bh - 36, 10);
      g.fillStyle = '#2b2c33';
      g.fill();
      // a flip: the top half folds down for a few frames after each change
      const ph2 = (t * 9 + i * 0.37) % 1;
      const flipping = t > 0.5 && t < 2.9 && ch !== ',' && ch !== ' ';
      g.fillStyle = '#16171b';
      g.fillRect(cx + 6, by + bh / 2 - 2, cwid - 12, 4);
      if (ch.trim()) {
        g.save();
        g.translate(cx + cwid / 2, by + bh / 2 + 6);
        if (flipping) g.scale(1, 0.85 + 0.15 * Math.abs(Math.cos(ph2 * Math.PI)));
        text(ch, 0, 0, bh * 0.66, '#f4f4f6', { align: 'center', base: 'middle', weight: 700 });
        g.restore();
      }
    }
    const lab = sub(t, 1.2, 1.6) * board;
    g.globalAlpha = clamp(s * 1.3) * lab;
    chip('本周渲染的视频', px + pw / 2, by + bh + 50, { align: 'center', size: 22, bg: '#1c1d22', fg: '#f4f4f6' });
    g.globalAlpha = clamp(s * 1.3);
    // the chart grows where the board was
    const c = sub(t, 3.9, 4.3);
    if (c > 0) {
      const vals = [42, 55, 49, 63, 71, 68, 86, 94, 108, 128];
      const x0 = px + 90, base = py + ph - 90, cwid2 = (pw - 180) / vals.length;
      g.strokeStyle = '#b7bbc6';
      g.lineWidth = 1;
      for (let k = 0; k <= 4; k++) {
        const y = base - k * 80;
        g.globalAlpha = c * 0.8;
        g.beginPath();
        g.moveTo(x0, y);
        g.lineTo(px + pw - 90, y);
        g.stroke();
      }
      g.globalAlpha = 1;
      vals.forEach((val, k) => {
        const q = spring(t, 4.0 + k * 0.06, 0.6);
        const h = (val / 130) * 320 * q;
        const last = k === vals.length - 1;
        rr(x0 + k * cwid2 + 14, base - h, cwid2 - 28, h, 8);
        g.fillStyle = last ? C.priC : '#9ea3b0';
        g.fill();
        g.globalAlpha = clamp(q);
        text(`W${k + 1}`, x0 + k * cwid2 + cwid2 / 2, base + 32, 18, '#5b5f6b', { align: 'center', font: MONO });
        g.globalAlpha = 1;
      });
      const call = spring(t, 5.0, 0.5);
      if (call > 0) {
        g.globalAlpha = clamp(call);
        const lx = x0 + 9.5 * cwid2, ly = base - 320 - 46 - 16 * (1 - call);
        chip('+18.5%', lx, ly, { align: 'center', size: 26, bg: C.priC, fg: C.onPriC, weight: 700 });
        g.globalAlpha = 1;
      }
    }
    g.restore();
    caption('数据播报图表', px + 4, py + ph + 96, clamp(s));
  };
}

// 03 · Footage beside code: a photograph graded in front of us, the wipe line showing before and after.
async function grade() {
  await need([P(1022)]);
  return (t) => {
    g.clearRect(0, 0, W, H);
    const pw = 1160, ph = 640, px = (W - pw) / 2, py = 10;
    const s = spring(t, 0.05, 0.6);
    g.save();
    g.globalAlpha = clamp(s * 1.4);
    shadow(true);
    rr(px, py, pw, ph, 28);
    g.fillStyle = '#000';
    g.fill();
    shadow(false);
    g.save();
    rr(px, py, pw, ph, 28);
    g.clip();
    const zoom = 1.18 - 0.1 * sub(t, 0, 3.6);
    const pan = -0.4 + 0.6 * sub(t, 0, 3.6);
    // before: flat and grey
    g.filter = 'saturate(0.35) contrast(0.85) brightness(0.9)';
    cover(I(P(1022)), px, py, pw, ph, zoom, pan, 0);
    // after: graded, revealed from the left as the line wipes across
    const wipe = px + pw * mix(0.08, 0.6, inOut(sub(t, 0.5, 2.6)));
    g.save();
    g.beginPath();
    g.rect(px, py, wipe - px, ph);
    g.clip();
    g.filter = 'saturate(1.35) contrast(1.12) brightness(1.05) hue-rotate(-12deg)';
    cover(I(P(1022)), px, py, pw, ph, zoom, pan, 0);
    g.restore();
    g.filter = 'none';
    g.fillStyle = '#fff';
    g.fillRect(wipe - 2, py, 4, ph);
    g.beginPath();
    g.arc(wipe, py + ph / 2, 22, 0, Math.PI * 2);
    g.fill();
    text('⇆', wipe, py + ph / 2 + 2, 24, '#111', { align: 'center', base: 'middle', weight: 700 });
    chip('之后', px + 28, py + 40, { size: 18, bg: 'rgba(0,0,0,.55)', fg: '#fff' });
    chip('之前', px + pw - 28, py + 40, { size: 18, bg: 'rgba(0,0,0,.55)', fg: '#fff', align: 'right' });
    g.restore();
    g.restore();
    caption('实拍素材 · 调色前后对比', px + 4, py + ph + 96, clamp(s));
  };
}

// 04 · Explainers: a spring drawn as it moves, the toy-like one beside it.
async function explain() {
  return (t) => {
    g.clearRect(0, 0, W, H);
    const pw = 1160, ph = 640, px = (W - pw) / 2, py = 10;
    const s = spring(t, 0.1, 0.7);
    g.save();
    g.globalAlpha = clamp(s * 1.3);
    g.translate(0, 50 * (1 - s));
    shadow(true);
    rr(px, py, pw, ph, 28);
    g.fillStyle = '#f3efe6';
    g.fill();
    shadow(false);
    text('弹簧是怎么「停下来」的', px + 60, py + 84, 40, '#22201c', { weight: 700, font: SERIF });
    text('位置 x(t) · 阻尼越小，越过终点越多', px + 60, py + 128, 22, '#6b655a', { weight: 500 });
    // axes
    const gx = px + 60, gy = py + 200, gw = 760, gh = 360;
    g.strokeStyle = '#cfc8b8';
    g.lineWidth = 2;
    g.beginPath();
    g.moveTo(gx, gy);
    g.lineTo(gx, gy + gh);
    g.lineTo(gx + gw, gy + gh);
    g.stroke();
    const target = gy + gh * 0.28;
    g.setLineDash([8, 8]);
    g.beginPath();
    g.moveTo(gx, target);
    g.lineTo(gx + gw, target);
    g.stroke();
    g.setLineDash([]);
    text('终点', gx + gw + 12, target + 7, 20, '#8a8272', { weight: 600 });
    const curve = (zeta, col, wid, until, dash) => {
      g.strokeStyle = col;
      g.lineWidth = wid;
      g.setLineDash(dash ?? []);
      g.beginPath();
      const n = Math.floor(200 * until);
      for (let i = 0; i <= n; i++) {
        const u = i / 200, v = spring(u * 1.6, 0, 0.9, zeta);
        const X = gx + u * gw, Y = gy + gh - v * (gy + gh - target);
        i ? g.lineTo(X, Y) : g.moveTo(X, Y);
      }
      g.stroke();
      g.setLineDash([]);
      const u = n / 200, v = spring(u * 1.6, 0, 0.9, zeta);
      return { x: gx + u * gw, y: gy + gh - v * (gy + gh - target), v };
    };
    const toy = sub(t, 3.0, 4.6);
    if (toy > 0) {
      const e = curve(0.18, '#c9b9a0', 4, toy, [10, 10]);
      if (toy > 0.98) text('像玩具 ✗', e.x - 10, gy + 60, 22, '#a0866a', { align: 'right', weight: 700 });
    }
    const main = sub(t, 0.6, 2.6);
    const e = curve(0.62, C.priC === '#334478' ? '#3a4f9a' : C.priC, 6, main);
    if (main > 0) {
      g.fillStyle = '#3a4f9a';
      g.beginPath();
      g.arc(e.x, e.y, 10, 0, Math.PI * 2);
      g.fill();
    }
    if (main >= 1) text('刚好 ✓', gx + gw - 10, target - 22, 22, '#3a4f9a', { align: 'right', weight: 700 });
    // the thing itself, moving as the curve says: a card rising to its place
    const bx = px + pw - 230, by0 = gy + gh, by1 = target;
    const v = main > 0 ? e.v : 0;
    g.strokeStyle = '#d9d2c2';
    g.lineWidth = 2;
    g.beginPath();
    g.moveTo(bx + 60, by1 - 40);
    g.lineTo(bx + 60, by0 + 40);
    g.stroke();
    const cy = by0 - v * (by0 - by1);
    shadow(true, 20, 10, 0.2);
    rr(bx, cy - 40, 120, 80, 18);
    g.fillStyle = '#3a4f9a';
    g.fill();
    shadow(false);
    text('卡片', bx + 60, cy + 2, 24, '#fff', { align: 'center', base: 'middle', weight: 700 });
    const stat = sub(t, 2.4, 2.8);
    g.globalAlpha = clamp(s * 1.3) * stat;
    text('overshoot 5.5%', bx + 60, gy + gh + 50, 20, '#6b655a', { align: 'center', weight: 600, font: MONO });
    g.restore();
    caption('原理可视化', px + 4, py + ph + 96, clamp(s));
  };
}

// Market → Studio: a grid of real Hub projects, one picked, opened, then an agent changing it on request.
const MARKET = [
  ['云窗 Kumomado 发布片', '工程', '/media/hub/kumomado-launch.jpg'],
  ['M3E 动态海报', '工程', '/media/hub/motion-poster.jpg'],
  ['Industrial UI', '素材包', S('industrial-ui-pv-6900-dark')],
  ['Footage', '素材包', S('footage-chrome-rings-210-dark')],
  ['Backgrounds', '素材包', S('backgrounds-showcase-827-light')],
  ['MOGA 样例工程', '工程', S('sample-moga-promo-1200-dark')],
];
async function market() {
  await need(MARKET.map((m) => m[2]));
  await needShapes();
  return (t) => {
    g.clearRect(0, 0, W, H);
    const pw = 1160, ph = 700, px = (W - pw) / 2, py = 0;
    const s = spring(t, 0.05, 0.6);
    g.save();
    g.globalAlpha = clamp(s * 1.4);
    g.translate(0, 40 * (1 - s));
    shadow(true);
    rr(px, py, pw, ph, 26);
    g.fillStyle = C.low;
    g.fill();
    shadow(false);
    // window bar
    ['#ff5f57', '#febc2e', '#28c840'].forEach((c, i) => {
      g.fillStyle = c;
      g.beginPath();
      g.arc(px + 30 + i * 22, py + 28, 7, 0, Math.PI * 2);
      g.fill();
    });
    const studio = inOut(sub(t, 3.9, 4.5));
    text(studio > 0.5 ? 'MOGA · 云窗 Kumomado 发布片' : 'MOGA · 素材市场', px + pw / 2, py + 34, 18, C.dim, { align: 'center', weight: 600 });
    g.save();
    rr(px, py + 56, pw, ph - 56, 0);
    g.clip();
    // ---- the market grid ----
    if (studio < 1) {
      g.save();
      g.globalAlpha *= 1 - studio;
      const chips = ['全部', '工程', '素材包', '组件', '技能', '音效'];
      let cx = px + 30;
      chips.forEach((c, i) => {
        cx += chip(c, cx, py + 96, { size: 18, bg: i === 1 ? C.priC : C.high, fg: i === 1 ? C.onPriC : C.dim, pad: 16 }) + 10;
      });
      const gx = px + 30, gy = py + 136, cw = (pw - 60 - 2 * 22) / 3, chh = cw * 0.5625;
      MARKET.forEach((m, i) => {
        const col = i % 3, row = Math.floor(i / 3);
        const q = spring(t, 0.2 + i * 0.06, 0.6);
        const x = gx + col * (cw + 22), y = gy + row * (chh + 92) + 20 * (1 - q);
        const hover = i === 0 ? outCubic(sub(t, 1.6, 1.9)) : 0;
        const press = i === 0 ? Math.sin(Math.PI * sub(t, 2.5, 2.75)) : 0;
        g.save();
        g.globalAlpha *= clamp(q * 1.4);
        g.translate(x + cw / 2, y + chh / 2);
        const k = 1 + 0.03 * hover - 0.03 * press;
        g.scale(k, k);
        g.translate(-cw / 2, -chh / 2);
        if (hover) shadow(true, 30, 12, 0.5);
        rr(0, 0, cw, chh, 16);
        g.save();
        g.clip();
        cover(I(m[2]), 0, 0, cw, chh, 1.02);
        g.restore();
        shadow(false);
        if (hover) {
          g.lineWidth = 3;
          g.strokeStyle = C.pri;
          rr(0, 0, cw, chh, 16);
          g.stroke();
        }
        text(m[0], 2, chh + 34, 20, C.on, { weight: 600 });
        text(m[1], 2, chh + 62, 16, C.dim, { weight: 500 });
        g.restore();
      });
      // the picked card opens into its page, with its 打开工程 button
      const open = inOut(sub(t, 2.75, 3.25));
      if (open > 0) {
        g.fillStyle = C.low;
        g.globalAlpha = open;
        g.fillRect(px, py + 56, pw, ph - 56);
        const hx = px + 40, hy = py + 90, hw = 640, hh = 360;
        rr(hx, hy, hw, hh, 18);
        g.save();
        g.clip();
        cover(I(MARKET[0][2]), hx, hy, hw, hh, 1.02);
        g.restore();
        text(MARKET[0][0], hx + hw + 40, hy + 50, 34, C.on, { weight: 700 });
        text('工程包 · 带完整工程', hx + hw + 40, hy + 92, 20, C.dim);
        ['合成 12', '组件 4', '音效 6', '规则 3'].forEach((c, i) => chip(c, hx + hw + 40 + (i % 2) * 140, hy + 150 + Math.floor(i / 2) * 54, { size: 18, bg: C.high, fg: C.on }));
        const bp = Math.sin(Math.PI * sub(t, 3.55, 3.8));
        g.save();
        g.translate(hx + hw + 40 + 130, hy + 320);
        g.scale(1 - 0.05 * bp, 1 - 0.05 * bp);
        chip('打开工程', 0, 0, { align: 'center', size: 24, bg: C.pri, fg: C.onPri, weight: 700, pad: 30 });
        g.restore();
        g.globalAlpha = 1;
      }
      g.restore();
    }
    // ---- the Studio: chat on the left, the film on the right ----
    if (studio > 0) {
      g.save();
      g.globalAlpha *= studio;
      const lx = px + 24, ly = py + 76, lw = 360, lh = ph - 100;
      rr(lx, ly, lw, lh, 18);
      g.fillStyle = C.mid;
      g.fill();
      text('对话', lx + 20, ly + 38, 18, C.dim, { weight: 600 });
      // the person's ask, typed out
      const ask = '片名换成我们的，配色用品牌蓝';
      const typed = ask.slice(0, Math.floor(ask.length * sub(t, 4.6, 5.6)));
      if (typed) {
        g.font = `600 19px ${SANS}`;
        const w = Math.min(lw - 60, g.measureText(ask).width + 32);
        rr(lx + lw - 20 - w, ly + 70, w, 46, 18);
        g.fillStyle = C.priC;
        g.fill();
        text(typed, lx + lw - 20 - w + 16, ly + 100, 19, C.onPriC, { weight: 600 });
      }
      // the agent's steps, one by one
      const steps = ['patch_composition  标题 → 新片名', 'put_token  brand.blue', 'lint  ✓ 0 个问题'];
      steps.forEach((st, i) => {
        const q = outCubic(sub(t, 6.0 + i * 0.35, 6.3 + i * 0.35));
        if (q <= 0) return;
        g.save();
        g.globalAlpha *= q;
        rr(lx + 20, ly + 140 + i * 52, lw - 40, 40, 12);
        g.fillStyle = C.high;
        g.fill();
        text(st, lx + 36, ly + 166 + i * 52, 16, i === 2 ? C.pri : C.on, { weight: 600, font: MONO });
        g.restore();
      });
      const done = outCubic(sub(t, 7.2, 7.5));
      if (done > 0) {
        g.save();
        g.globalAlpha *= done;
        text('好了：改了 2 处，lint 通过。', lx + 20, ly + 330, 19, C.on, { weight: 600 });
        g.restore();
      }
      rr(lx + 16, ly + lh - 64, lw - 32, 48, 24);
      g.fillStyle = C.high;
      g.fill();
      text('说说想怎么改', lx + 36, ly + lh - 34, 17, C.dim);
      // preview
      const vx = lx + lw + 24, vy = ly, vw = pw - lw - 72, vh = vw * 0.5625;
      rr(vx, vy, vw, vh, 18);
      g.save();
      g.clip();
      // the film being changed: its title card, renamed and recoloured when the agent is done
      const sw = outCubic(sub(t, 6.9, 7.4));
      g.save();
      g.globalAlpha = 1 - sw;
      cover(I(MARKET[0][2]), vx, vy, vw, vh, 1.0);
      g.restore();
      g.save();
      const bgc = g.createLinearGradient(vx, vy, vx + vw, vy + vh);
      bgc.addColorStop(0, '#1d3a8a');
      bgc.addColorStop(1, '#0e1a40');
      g.globalAlpha = sw;
      g.fillStyle = bgc;
      g.fillRect(vx, vy, vw, vh);
      g.globalAlpha = sw;
      const k = 0.9 + 0.1 * spring(t, 6.9, 0.6);
      g.translate(vx + vw / 2, vy + vh / 2);
      g.scale(k, k);
      text('Vibe video', 0, 10, 96, '#ffffff', { align: 'center', base: 'middle', weight: 700 });
      text('MOGA · 我们的片子', 0, 84, 24, 'rgba(219,225,255,.8)', { align: 'center', weight: 500 });
      g.restore();
      g.restore();
      // play bar with its comment pins
      const by = vy + vh + 30;
      rr(vx, by, vw, 8, 4);
      g.fillStyle = C.high;
      g.fill();
      rr(vx, by, vw * (0.2 + 0.5 * sub(t, 4.4, 8.4)), 8, 4);
      g.fillStyle = C.pri;
      g.fill();
      text('预览', vx, by + 46, 18, C.dim, { weight: 600 });
      g.restore();
    }
    g.restore();
    // the pointer: to the card, press, then to 打开工程
    const pts = [
      [0.9, px + pw * 0.75, py + ph * 0.9],
      [1.7, px + 170, py + 230],
      [2.6, px + 175, py + 235],
      [3.3, px + 40 + 640 + 170, py + 90 + 320 + 6],
      [4.1, px + 40 + 640 + 175, py + 90 + 320 + 10],
    ];
    if (t > 0.9 && t < 4.3) {
      let x = pts[0][1], y = pts[0][2];
      for (let i = 1; i < pts.length; i++) {
        const q = inOut(sub(t, pts[i - 1][0], pts[i][0]));
        if (t >= pts[i - 1][0]) {
          x = mix(pts[i - 1][1], pts[i][1], q);
          y = mix(pts[i - 1][2], pts[i][2], q);
        }
      }
      const press = Math.max(Math.sin(Math.PI * sub(t, 2.5, 2.75)), Math.sin(Math.PI * sub(t, 3.55, 3.8)));
      pointer(x, y, press, sub(t, 0.9, 1.2) * (1 - sub(t, 4.0, 4.3)));
    }
    g.restore();
    caption(t < 4 ? '素材市场 · 工程包' : 'Studio · Agent 按你的话改', px + 4, py + ph + 62, clamp(s));
  };
}

// Taste → lint: circle what is off, it becomes a note, the note becomes a rule, every film after is checked by it.
async function taste() {
  await need([S('depth-depth-279-dark'), ...['launch-showcase-207-dark', 'data-motion-showcase-387-dark', 'kinetic-type-showcase-438-dark', 'product-ui-showcase-1362-dark', 'callouts-showcase-517-dark'].map(S)]);
  return (t) => {
    g.clearRect(0, 0, W, H);
    const pw = 1160, ph = 640, px = (W - pw) / 2, py = 10;
    const s = spring(t, 0.05, 0.6);
    g.save();
    g.globalAlpha = clamp(s * 1.4);
    g.translate(0, 40 * (1 - s));
    // the frame under review, moving left as the rule takes the stage
    const move = inOut(sub(t, 2.6, 3.3));
    const fw = mix(820, 560, move), fh = fw * 0.5625, fx = mix(px + (pw - 820) / 2, px, move), fy = py + mix(20, 0, move);
    shadow(true);
    rr(fx, fy, fw, fh, 20);
    g.save();
    g.clip();
    cover(I(S('depth-depth-279-dark')), fx, fy, fw, fh, 1.0);
    g.restore();
    shadow(false);
    // circle the hero card
    const cx = fx + fw * 0.505, cy = fy + fh * 0.56;
    scribble(cx, cy, fw * 0.14, fh * 0.17, inOut(sub(t, 0.35, 0.95)), C.pri, 5);
    // the note, with its verdict
    const n = spring(t, 1.0, 0.55);
    const ruled = inOut(sub(t, 2.6, 3.2));
    if (n > 0) {
      g.save();
      g.globalAlpha *= clamp(n * 1.4);
      const nx = mix(cx + fw * 0.18, fx + 20, ruled), ny = mix(cy - fh * 0.32, fy + fh + 30, ruled);
      rr(nx, ny, 430, 116, 18);
      g.fillStyle = C.high;
      g.fill();
      chip('👎 不好', nx + 18, ny + 34, { size: 17, bg: C.err, fg: '#3b0907', pad: 12 });
      text('卡片弹得太厉害，像玩具', nx + 20, ny + 92, 24, C.on, { weight: 600 });
      g.restore();
    }
    // the rule it turns into, kept in TASTE.md
    const r = spring(t, 2.0, 0.6);
    if (r > 0) {
      const rx = mix(px + 300, px + 600, move), ry = py + mix(560, 10, move), rw = 560;
      g.save();
      g.globalAlpha *= clamp(r * 1.3);
      rr(rx, ry, rw, 132, 18);
      g.fillStyle = C.mid;
      g.fill();
      text('TASTE.md · 新规则', rx + 22, ry + 38, 18, C.dim, { weight: 600 });
      text('enter.overshoot ≤ 0.055', rx + 22, ry + 92, 32, C.pri, { weight: 700, font: MONO });
      g.restore();
    }
    // lint across the films made after: one still breaks it
    const films = ['发布片 A', '数据周报', '字幕动效', 'App 演示', '标注讲解'];
    const lx = px + 600, ly = py + 170;
    films.forEach((f, i) => {
      const q = outCubic(sub(t, 3.4 + i * 0.16, 3.7 + i * 0.16));
      if (q <= 0) return;
      const src = S(['launch-showcase-207-dark', 'data-motion-showcase-387-dark', 'kinetic-type-showcase-438-dark', 'product-ui-showcase-1362-dark', 'callouts-showcase-517-dark'][i]);
      const y = ly + i * 84;
      g.save();
      g.globalAlpha *= q;
      g.translate(20 * (1 - q), 0);
      rr(lx, y, 560, 70, 14);
      g.fillStyle = C.low;
      g.fill();
      rr(lx + 10, y + 9, 92, 52, 8);
      g.save();
      g.clip();
      cover(I(src), lx + 10, y + 9, 92, 52);
      g.restore();
      text(f, lx + 122, y + 43, 22, C.on, { weight: 600 });
      const checked = sub(t, 4.2 + i * 0.22, 4.3 + i * 0.22);
      if (checked > 0) {
        const bad = i === 3;
        chip(bad ? '✗ overshoot 0.12' : '✓ 通过', lx + 540, y + 35, { align: 'right', size: 18, bg: bad ? C.err : C.priC, fg: bad ? '#3b0907' : C.onPriC, font: bad ? MONO : SANS });
      }
      g.restore();
    });
    g.restore();
    caption('圈出来 → 一条意见 → 一条规则 → 每支片子都检查', px + 4, py + ph + 96, clamp(s));
  };
}

// Edit one thing, render only that: ten edits, what each costs, and the frames the cache keeps.
async function cache() {
  return (t) => {
    g.clearRect(0, 0, W, H);
    const pw = 1160, ph = 640, px = (W - pw) / 2, py = 10;
    const s = spring(t, 0.05, 0.6);
    g.save();
    g.globalAlpha = clamp(s * 1.4);
    g.translate(0, 40 * (1 - s));
    rr(px, py, pw, ph, 28);
    g.fillStyle = C.low;
    g.fill();
    text('改 10 遍，各要重新渲多少？', px + 50, py + 70, 30, C.on, { weight: 700 });
    // legend
    chip('生成式视频：每次全部重跑', px + pw - 50, py + 60, { align: 'right', size: 17, bg: C.top, fg: C.on });
    chip('MOGA：只重渲变了的帧', px + pw - 50, py + 108, { align: 'right', size: 17, bg: C.priC, fg: C.onPriC });
    const base = py + 430, x0 = px + 70, col = (pw - 140) / 10;
    // MOGA's share each time: one shot changed, the rest from the frame cache
    const ours = [1, 0.12, 0.08, 0.15, 0.1, 0.06, 0.11, 0.09, 0.07, 0.1];
    for (let i = 0; i < 10; i++) {
      const q = spring(t, 0.4 + i * 0.07, 0.6);
      const full = 270 * q;
      rr(x0 + i * col + 10, base - full, col * 0.38, full, 6);
      g.fillStyle = C.top;
      g.fill();
      const m = spring(t, 1.2 + i * 0.07, 0.6) * ours[i] * 270;
      rr(x0 + i * col + 10 + col * 0.42, base - m, col * 0.38, Math.max(m, 0.1), 6);
      g.fillStyle = C.pri;
      g.fill();
      g.globalAlpha = clamp(q);
      text(i === 0 ? '第 1 版' : `改 ${i}`, x0 + i * col + col * 0.4, base + 32, 17, C.dim, { align: 'center' });
      g.globalAlpha = clamp(s * 1.4);
    }
    // the filmstrip: 48 frames, only the changed ones lit
    const fy = base + 80, fw = (pw - 140) / 48;
    for (let k = 0; k < 48; k++) {
      const q = sub(t, 2.6 + k * 0.012, 2.8 + k * 0.012);
      const changed = k >= 20 && k < 26;
      rr(x0 + k * fw + 1, fy, fw - 3, 44, 4);
      g.fillStyle = changed && t > 3.4 ? C.pri : C.top;
      g.globalAlpha = clamp(s * 1.4) * q;
      g.fill();
    }
    g.globalAlpha = clamp(s * 1.4) * sub(t, 3.4, 3.8);
    text('6 帧重渲', x0 + 23 * fw, fy + 76, 18, C.pri, { align: 'center', weight: 700 });
    text('其余 42 帧从帧缓存复用', x0 + (pw - 140), fy + 76, 18, C.dim, { align: 'right', weight: 600 });
    g.restore();
  };
}

// The end: the mark morphs through M3E's shapes and settles on the soft-burst.
async function logo() {
  await needShapes();
  const seq = ['oval', 'cookie-4', 'sunny', 'pentagon', 'cookie-9', 'soft-burst'];
  return (t) => {
    g.clearRect(0, 0, W, H);
    const size = Math.min(W, H) * 0.92;
    const s = spring(t, 0, 0.8);
    const k = clamp((t - 0.1) / 0.22, 0, seq.length - 1);
    const i = Math.min(seq.length - 2, Math.floor(k)), f = k - i;
    g.save();
    g.globalAlpha = clamp(s * 1.5);
    g.translate(W / 2, H / 2);
    g.scale(0.4 + 0.6 * s, 0.4 + 0.6 * s);
    rr(-size / 2, -size / 2, size, size, size * 0.3);
    g.fillStyle = C.priC;
    g.fill();
    shapePath(seq[i], seq[i + 1], k >= seq.length - 1 ? 1 : inOut(f), 0, 0, size * 0.62, mix(-120, 0, outCubic(sub(t, 0, 1.6))));
    g.fillStyle = C.onPriC;
    g.fill();
    g.restore();
  };
}

const PARTS = { wall, ground, chapters, brand, launch, data, grade, explain, market, taste, cache, logo };

export async function mount(name) {
  const cv = document.querySelector('canvas') ?? document.body.appendChild(document.createElement('canvas'));
  cv.width = W;
  cv.height = H;
  cv.style.cssText = 'position:fixed;inset:0;width:100%;height:100%';
  document.body.style.margin = '0';
  g = cv.getContext('2d');
  try {
    await document.fonts?.load?.(`700 40px ${SANS}`);
  } catch {}
  const ready = PARTS[name]();
  window.seek = async (t) => {
    const draw = await ready;
    draw(t);
  };
}
