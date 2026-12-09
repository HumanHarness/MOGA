// Prototype of a video-only render pipeline with an HTML-like source format.
// Every attribute the model writes is a property; a value written as "time value [ease]; ..." is keyframes;
// "{expr}" is a formula of i (repeat index), t (seconds), f (frame). Nothing else to follow: the parser
// finds every property and keyframe by itself, and set() writes an edit back into the same source text.
import { createCanvas, GlobalFonts } from '@napi-rs/canvas';
import fs from 'node:fs';
const FONT = process.env.FONT ?? '/usr/share/fonts/opentype/inter/Inter-Bold.otf';
GlobalFonts.registerFromPath(FONT, 'Inter');

// ---------- source: a tiny XML parser that keeps attribute order and text ----------
export function parse(src) {
  const root = { tag: '#root', attrs: [], children: [] },
    stack = [root];
  const re = /<!--[\s\S]*?-->|<\/([\w-]+)\s*>|<([\w-]+)((?:\s+[\w:-]+\s*=\s*"[^"]*")*)\s*(\/?)>|([^<]+)/g;
  for (let m; (m = re.exec(src));) {
    if (m[1]) stack.pop();
    else if (m[2]) {
      const el = { tag: m[2], attrs: [...m[3].matchAll(/([\w:-]+)\s*=\s*"([^"]*)"/g)].map((a) => [a[1], a[2]]), children: [] };
      stack.at(-1).children.push(el);
      if (!m[4]) stack.push(el);
    } else if (m[5] && m[5].trim()) stack.at(-1).children.push({ tag: '#text', text: m[5].trim() });
  }
  return root.children[0];
}
export function serialize(el, ind = '') {
  if (el.tag === '#text') return ind + el.text;
  const a = el.attrs.map(([k, v]) => ` ${k}="${v}"`).join('');
  if (!el.children.length) return `${ind}<${el.tag}${a} />`;
  if (el.children.length === 1 && el.children[0].tag === '#text') return `${ind}<${el.tag}${a}>${el.children[0].text}</${el.tag}>`;
  return `${ind}<${el.tag}${a}>\n${el.children.map((c) => serialize(c, ind + '  ')).join('\n')}\n${ind}</${el.tag}>`;
}

// ---------- values ----------
const time = (s) => (s.endsWith('ms') ? parseFloat(s) / 1000 : s.endsWith('f') ? { frames: parseFloat(s) } : parseFloat(s));
const EASES = {
  linear: (x) => x,
  'ease-in': (x) => x * x * x,
  'ease-out': (x) => 1 - (1 - x) ** 3,
  'ease-in-out': (x) => (x < 0.5 ? 4 * x * x * x : 1 - (-2 * x + 2) ** 3 / 2),
  spring: (x) => 1 - Math.exp(-6 * x) * Math.cos(9 * x) * (1 - x), // a light overshoot settling at 1
  back: (x) => 1 + 2.7 * (x - 1) ** 3 + 1.7 * (x - 1) ** 2,
};
const isKeys = (v) => /^\s*-?[\d.]+(s|ms|f)\s+\S/.test(v);
export function classify(v) {
  if (/^\{[\s\S]*\}$/.test(v.trim())) return 'expr';
  if (isKeys(v)) return 'keys';
  return 'const';
}
export function parseKeys(v) {
  return v
    .split(';')
    .map((seg) => seg.trim())
    .filter(Boolean)
    .map((seg) => {
      const [t, ...rest] = seg.split(/\s+/);
      const ease = rest.length > 1 && EASES[rest.at(-1)] ? rest.pop() : 'ease-in-out';
      return { t: time(t), v: rest.join(' '), ease };
    });
}
const hex = (c) => {
  const n = parseInt(c.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
};
function lerp(a, b, k) {
  if (a.startsWith('#') && b.startsWith('#')) {
    const x = hex(a),
      y = hex(b);
    return `rgb(${x.map((c, i) => Math.round(c + (y[i] - c) * k)).join(',')})`;
  }
  const na = parseFloat(a),
    nb = parseFloat(b);
  return Number.isNaN(na) ? (k < 1 ? a : b) : na + (nb - na) * k;
}
function compile(el, fps) {
  // each attribute becomes a function of (t, scope)
  el.fn = {};
  for (const [k, v] of el.attrs) {
    const kind = classify(v);
    if (kind === 'const') {
      const n = Number(v);
      const c = v !== '' && !Number.isNaN(n) ? n : v;
      el.fn[k] = () => c;
    } else if (kind === 'expr') {
      const f = new Function('i', 't', 'f', 'n', 'Math', `with (Math) return (${v.trim().slice(1, -1)})`);
      el.fn[k] = (t, s) => f(s.i ?? 0, t, Math.round(t * fps), s.n ?? 1, Math);
    } else {
      const keys = parseKeys(v).map((x) => ({ ...x, t: typeof x.t === 'object' ? x.t.frames / fps : x.t }));
      el.fn[k] = (t) => {
        if (t <= keys[0].t) return lerp(keys[0].v, keys[0].v, 0);
        for (let j = 1; j < keys.length; j++)
          if (t < keys[j].t) {
            const a = keys[j - 1],
              b = keys[j];
            return lerp(a.v, b.v, EASES[b.ease]((t - a.t) / (b.t - a.t)));
          }
        return lerp(keys.at(-1).v, keys.at(-1).v, 0);
      };
    }
  }
  for (const c of el.children) if (c.tag !== '#text') compile(c, fps);
}

// ---------- the document: load, list properties, edit ----------
export class Film {
  constructor(src) {
    this.load(src);
  }
  load(src) {
    this.root = parse(src);
    const a = Object.fromEntries(this.root.attrs);
    this.width = +a.width || 1920;
    this.height = +a.height || 1080;
    this.fps = +a.fps || 60;
    this.duration = time(a.duration ?? '4s');
    this.frames = Math.round(this.duration * this.fps);
    this.paths = new Map();
    this.#index(this.root, '');
    compile(this.root, this.fps);
  }
  #index(el, parent) {
    let n = 0;
    for (const c of el.children) {
      if (c.tag === '#text') continue;
      const id = c.attrs.find(([k]) => k === 'id')?.[1];
      const p = id ? `#${id}` : `${parent}/${c.tag}[${n++}]`;
      this.paths.set(p, c);
      this.#index(c, p);
    }
  }
  /** Every property the source wrote, found without any annotation: what the UI shows as controls. */
  properties() {
    const out = [];
    for (const [path, el] of this.paths)
      for (const [prop, v] of el.attrs) {
        if (prop === 'id') continue;
        const kind = classify(v);
        out.push({ path, tag: el.tag, prop, kind, ...(kind === 'keys' ? { keys: parseKeys(v) } : { value: v }) });
      }
    return out;
  }
  /** An edit from the UI (or the model): writes the value back into the source, so the text stays the truth. */
  set(path, prop, value) {
    const el = this.paths.get(path);
    if (!el) throw new Error(`no element ${path}`);
    const a = el.attrs.find(([k]) => k === prop);
    if (a) a[1] = value;
    else el.attrs.push([prop, value]);
    compile(el, this.fps);
  }
  setKey(path, prop, t, v) {
    const el = this.paths.get(path),
      cur = el.attrs.find(([k]) => k === prop)?.[1] ?? '';
    const keys = classify(cur) === 'keys' ? parseKeys(cur) : [];
    const at = keys.find((k) => k.t === t);
    if (at) at.v = String(v);
    else {
      keys.push({ t, v: String(v), ease: 'ease-in-out' });
      keys.sort((a, b) => a.t - b.t);
    }
    this.set(path, prop, keys.map((k) => `${k.t}s ${k.v} ${k.ease}`).join('; '));
  }
  source() {
    return serialize(this.root) + '\n';
  }

  // ---------- frames out ----------
  canvas() {
    return (this.cv ??= createCanvas(this.width, this.height));
  }
  draw(frame, scale = 1) {
    const cv = this.canvas(),
      g = cv.getContext('2d'),
      t = frame / this.fps;
    g.setTransform(scale, 0, 0, scale, 0, 0);
    const bg = this.root.fn.background?.(t, {}) ?? '#000';
    g.globalAlpha = 1;
    g.fillStyle = bg;
    g.fillRect(0, 0, this.width, this.height);
    for (const c of this.root.children) this.#paint(g, c, t, {});
    return cv;
  }
  rgba(frame) {
    const cv = this.draw(frame);
    return cv.getContext('2d').getImageData(0, 0, this.width, this.height).data;
  }
  #paint(g, el, t, scope) {
    if (el.tag === '#text') return;
    const v = (k, d) => (el.fn[k] ? el.fn[k](t, scope) : d);
    if (el.tag === 'repeat') {
      const n = v('count', 1);
      for (let i = 0; i < n; i++) for (const c of el.children) this.#paint(g, c, t, { ...scope, i, n });
      return;
    }
    const start = v('start', 0),
      end = v('end', Infinity);
    if (t < start || t >= end) return;
    const lt = t; // times are absolute in this prototype
    g.save();
    g.globalAlpha *= v('opacity', 1);
    g.translate(v('x', 0), v('y', 0));
    g.rotate((v('rotate', 0) * Math.PI) / 180);
    const s = v('scale', 1);
    g.scale(s, s);
    const fill = v('fill', '#fff');
    if (el.tag === 'rect') {
      const w = v('w', 100),
        h = v('h', 100);
      g.fillStyle = fill;
      g.beginPath();
      g.roundRect(-w / 2, -h / 2, w, h, v('radius', 0));
      g.fill();
    } else if (el.tag === 'ellipse') {
      g.fillStyle = fill;
      g.beginPath();
      g.ellipse(0, 0, v('rx', 50), v('ry', v('rx', 50)), 0, 0, Math.PI * 2);
      g.fill();
    } else if (el.tag === 'text') {
      const txt = el.children.find((c) => c.tag === '#text')?.text ?? '';
      g.font = `${v('weight', 700)} ${v('size', 64)}px Inter`;
      g.fillStyle = fill;
      g.textAlign = v('align', 'center');
      g.textBaseline = 'middle';
      const reveal = v('reveal', 1);
      g.fillText(txt.slice(0, Math.round(txt.length * reveal)), 0, 0);
    }
    for (const c of el.children) this.#paint(g, c, lt, scope);
    g.restore();
  }
}
export const load = (file) => new Film(fs.readFileSync(file, 'utf8'));
