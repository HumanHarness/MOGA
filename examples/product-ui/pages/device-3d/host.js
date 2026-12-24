// core/eases.ts
var HALF_PI = Math.PI / 2;
var TWO_PI = Math.PI * 2;
var clamp = (v, a, b) => Math.min(b, Math.max(a, v));
var expoIn = (u) => (2 ** (10 * u) - 1) / 1023;
var POWERS = { Quad: 2, Cubic: 3, Quart: 4, Quint: 5 };
var IN = {
  Sine: () => (u) => 1 - Math.cos(u * HALF_PI),
  Circ: () => (u) => 1 - Math.sqrt(1 - u * u),
  Expo: () => expoIn,
  Bounce: () => (u) => {
    let pow2, b = 4;
    while (u < ((pow2 = 2 ** --b) - 1) / 11 && b) ;
    return 1 / 4 ** (3 - b) - 7.5625 * ((pow2 * 3 - 2) / 22 - u) ** 2;
  },
  Back: (overshoot = 1.7) => (u) => (overshoot + 1) * u * u * u - overshoot * u * u,
  Elastic: (amplitude = 1, period = 0.3) => {
    const a = clamp(amplitude, 1, 10);
    const p = clamp(period, 1e-6, 2);
    const s = p / TWO_PI * Math.asin(1 / a);
    const e = TWO_PI / p;
    return (u) => -a * expoIn(u) * Math.sin((1 - u - s) * e);
  }
};
var TYPES = {
  in: (f) => f,
  out: (f) => (u) => 1 - f(1 - u),
  inOut: (f) => (u) => u < 0.5 ? f(u * 2) / 2 : 1 - f(u * -2 + 2) / 2,
  outIn: (f) => (u) => u < 0.5 ? (1 - f(1 - u * 2)) / 2 : (f(u * 2 - 1) + 1) / 2
};
function linearStops(stops) {
  if (stops.length < 2) return null;
  const xs = [];
  const ys = [];
  stops.forEach((s, i) => {
    const [y, x] = String(s).trim().split(/\s+/);
    ys.push(parseFloat(y));
    xs.push(i === 0 ? 0 : i === stops.length - 1 ? 1 : x !== void 0 ? parseFloat(x) / 100 : i / (stops.length - 1));
  });
  if (![...xs, ...ys].every(Number.isFinite)) return null;
  return (u) => {
    for (let i = 1; i < xs.length; i++)
      if (u <= xs[i]) return xs[i] === xs[i - 1] ? ys[i] : ys[i - 1] + (ys[i] - ys[i - 1]) * (u - xs[i - 1]) / (xs[i] - xs[i - 1]);
    return ys[ys.length - 1];
  };
}
var steps = (n = 10, fromStart = false) => (u) => (fromStart ? Math.ceil : Math.floor)(clamp(u, 0, 1) * n) / n;
function irregular(length = 10, randomness = 1, seed = 1) {
  let s = Math.abs(Math.floor(seed)) % 2147483646 || 1;
  const draw = () => (s = s * 16807 % 2147483647) / 2147483647;
  const total = Math.max(length - 1, 1);
  const v = [0];
  for (let i = 0; i < total; i++) v.push(v[i] + draw() ** randomness);
  return linearStops(v.map((x) => x / v[total]));
}
var cache = /* @__PURE__ */ new Map();
function namedEase(name) {
  if (cache.has(name)) return cache.get(name);
  const m = /^\s*([A-Za-z]+)\s*(?:\((.*)\))?\s*$/.exec(name);
  let f = null;
  if (m) {
    const [, id, rawArgs] = m;
    const args = rawArgs === void 0 ? [] : rawArgs.split(",").map((a) => a.trim());
    const nums = args.map(Number);
    const type = /^(inOut|outIn|in|out)/.exec(id)?.[1];
    const family = type ? id.slice(type.length) : "";
    if (id === "steps") f = steps(nums[0] || 10, args[1] === "true" || args[1] === "start");
    else if (id === "irregular") f = irregular(nums[0] || 10, Number.isFinite(nums[1]) ? nums[1] : 1, nums[2] || 1);
    else if (id === "linear" && args.length) f = linearStops(args);
    else if (type && !family) {
      const p = Number.isFinite(nums[0]) && args.length ? nums[0] : 1.68;
      f = TYPES[type]((u) => u ** p);
    } else if (type && POWERS[family] && !args.length) f = TYPES[type]((u) => u ** POWERS[family]);
    else if (type && IN[family] && (!args.length || family === "Back" || family === "Elastic")) f = TYPES[type](IN[family](...args.length ? nums : []));
  }
  if (f && !Number.isFinite(f(0.5))) f = null;
  cache.set(name, f);
  return f;
}

// core/core.ts
var clamp2 = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
function spring(s, k, z) {
  if (s <= 0) return 0;
  const w = Math.sqrt(k);
  if (z >= 1) {
    if (z === 1) return 1 - Math.exp(-w * s) * (1 + w * s);
    const r = Math.sqrt(z * z - 1), a = -w * (z - r), b = -w * (z + r);
    return 1 - (b * Math.exp(a * s) - a * Math.exp(b * s)) / (b - a);
  }
  const wd = w * Math.sqrt(1 - z * z);
  return 1 - Math.exp(-z * w * s) * (Math.cos(wd * s) + z * w / wd * Math.sin(wd * s));
}
function feltSpring(bounce, dur) {
  if (!(bounce > -1 && bounce < 1 && dur > 0)) return null;
  return { stiffness: (2 * Math.PI / dur) ** 2, damping: bounce >= 0 ? 1 - bounce : 1 / (1 + bounce) };
}
function bezier(u, [x1, y1, x2, y2]) {
  if (u <= 0) return 0;
  if (u >= 1) return 1;
  const bx = (s2) => 3 * (1 - s2) * (1 - s2) * s2 * x1 + 3 * (1 - s2) * s2 * s2 * x2 + s2 * s2 * s2;
  let lo = 0, hi = 1;
  for (let i = 0; i < 40; i++) {
    const m = (lo + hi) / 2;
    if (bx(m) < u) lo = m;
    else hi = m;
  }
  const s = (lo + hi) / 2;
  return 3 * (1 - s) * (1 - s) * s * y1 + 3 * (1 - s) * s * s * y2 + s * s * s;
}
var settleCache = /* @__PURE__ */ new Map();
function settleTime(k, z, eps = 1e-3) {
  const key = k + ":" + z + ":" + eps;
  const hit = settleCache.get(key);
  if (hit !== void 0) return hit;
  const dt = 1 / 240;
  let last = 0;
  for (let s = 0; s < 10; s += dt) if (Math.abs(1 - spring(s, k, z)) > eps) last = s;
  const out = +(last + dt).toFixed(3);
  settleCache.set(key, out);
  return out;
}
var DEFAULT_EASE = "{md.sys.motion.spring.standard.spatial.default}";
var isRef = (v) => typeof v === "string" && /^\{[^}]+\}$/.test(v);
function resolve(v, tokens, theme = "light") {
  if (typeof v !== "string" || !isRef(v)) return v;
  const t = tokens[v.slice(1, -1)];
  if (!t) return void 0;
  return theme === "dark" && t.dark !== void 0 ? t.dark : t.value;
}
var hex = (h) => {
  h = h.replace("#", "");
  if (h.length === 3)
    h = h.split("").map((c) => c + c).join("");
  return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16));
};
var toHex = (c) => "#" + c.map(
  (x) => Math.round(clamp2(x, 0, 255)).toString(16).padStart(2, "0")
).join("");
var isColor = (v) => typeof v === "string" && /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.test(v);
function easeSpec(seg, tokens) {
  const e = seg.ease || DEFAULT_EASE;
  if (typeof e === "string" && isRef(e)) {
    const t = tokens[e.slice(1, -1)];
    if (t && t.type === "spring" && Number.isFinite(t.value.stiffness))
      return { kind: "spring", k: t.value.stiffness, z: t.value.damping, settle: settleTime(t.value.stiffness, t.value.damping) };
    if (t && (t.type === "transition" || t.type === "cubicBezier")) return bezierSpec(t.type === "transition" ? t.value : { bezier: t.value, dur: seg.dur });
    if (t && t.value && typeof t.value === "object" && "curve" in t.value) return curveSpec(t.value.curve, t.value.dur ?? seg.dur);
    return null;
  }
  if (typeof e === "object" && "bezier" in e) return bezierSpec({ bezier: e.bezier, dur: e.dur ?? seg.dur });
  if (typeof e === "object" && "stiffness" in e) return { kind: "spring", k: e.stiffness, z: e.damping, settle: settleTime(e.stiffness, e.damping) };
  if (typeof e === "object" && "bounce" in e) {
    const s = feltSpring(Number(e.bounce), Number(e.dur));
    return s && { kind: "spring", k: s.stiffness, z: s.damping, settle: settleTime(s.stiffness, s.damping) };
  }
  if (typeof e === "object" && "curve" in e) return curveSpec(e.curve, e.dur);
  if (typeof e === "string" && e !== "linear") return curveSpec(e, seg.dur || 0.5);
  if (e === "linear" || typeof e === "object" && "linear" in e) {
    const d = typeof e === "object" && "linear" in e && e.linear || seg.dur || 0.5;
    return { kind: "linear", d, settle: d };
  }
  return null;
}
function bezierSpec(v) {
  const p = v.bezier;
  const d = Number(v.dur);
  if (!Array.isArray(p) || p.length !== 4 || !p.every((n) => Number.isFinite(n)) || !(d > 0)) return null;
  return { kind: "bezier", p, d, settle: d };
}
function curveSpec(name, dur) {
  const d = Number(dur);
  if (typeof name !== "string" || !namedEase(name) || !(d > 0)) return null;
  return { kind: "curve", name, d, settle: d };
}
function easeAt(spec, s) {
  if (!spec) return s >= 0 ? 1 : 0;
  if (spec.kind === "spring") return spring(s, spec.k, spec.z);
  if (spec.kind === "bezier") return bezier(s / spec.d, spec.p);
  if (spec.kind === "curve") return s <= 0 ? 0 : s >= spec.d ? 1 : namedEase(spec.name)(s / spec.d);
  return clamp2(s / spec.d);
}
function mixValue(a, b, p, tokens, theme = "light") {
  return lerp(a, b, p, tokens, theme);
}
function lerp(a, b, p, tokens, theme) {
  a = resolve(a, tokens, theme);
  b = resolve(b, tokens, theme);
  if (typeof a === "number" && typeof b === "number") return a + (b - a) * p;
  if (isColor(a) && isColor(b)) {
    const x = hex(a), y = hex(b);
    return toHex(x.map((v, i) => v + (y[i] - v) * p));
  }
  return p < 0.5 ? a : b;
}

// runtime/component-ctx.ts
function motionCtx(tokens, th) {
  const specs = /* @__PURE__ */ new Map();
  const progress = (ease, s, dur) => {
    const key = typeof ease === "string" && dur === void 0 ? ease : JSON.stringify([ease, dur]);
    if (!specs.has(key)) specs.set(key, easeSpec({ ease, dur }, tokens));
    return easeAt(specs.get(key), s);
  };
  return {
    /** progress (0 → 1, past 1 where a spring swings) of a move s seconds in, on any ease a keyframe takes */
    ease: progress,
    /** a number or colour from a to b along an ease, s seconds into the move */
    tween: (a, b, ease, s, dur) => mixValue(a, b, progress(ease, s, dur), tokens, th),
    /** a token's value in the theme shown: token('md.sys.color.primary'), token('{md.sys.shape.corner.large}') */
    token: (name) => resolve(name.startsWith("{") ? name : `{${name}}`, tokens, th)
  };
}
var seeded = (seed) => (i) => {
  let h = (Math.imul(seed | 0, 2654435761) ^ Math.imul((i | 0) + 1663821227, 2246822507)) >>> 0;
  h = Math.imul(h ^ h >>> 15, 739982445) >>> 0;
  h = Math.imul(h ^ h >>> 12, 695872825) >>> 0;
  return ((h ^ h >>> 15) >>> 0) / 4294967296;
};
var settled = (w) => w.then(
  () => {
  },
  () => {
  }
);

// runtime/component-host.ts
var { moga, __moga: given } = window;
var host = JSON.parse(document.getElementById("moga-host").textContent);
document.documentElement.dataset.m3eMode = host.theme;
function typed(type, v) {
  if (type === "number") return typeof v === "number" ? v : Number(v);
  if (type === "boolean") return v === true || v === "true" || typeof v === "number" && v !== 0;
  if ((type === "array" || type === "object") && typeof v === "string") {
    try {
      return JSON.parse(v);
    } catch {
      return v;
    }
  }
  return v;
}
var motion = motionCtx(host.tokens, host.theme);
var colors = {};
for (const [k, tok] of Object.entries(host.tokens)) if (tok.type === "color") colors[k] = String(host.theme === "dark" && tok.dark ? tok.dark : tok.value);
var src = (p) => /^[a-z]+:/i.test(p) ? p : new URL(p.replace(/^\.?\//, ""), new URL(host.project, document.baseURI)).href;
var styled = Promise.all(
  (given.sheets ?? []).map((href) => {
    const link = document.createElement("link");
    link.rel = "stylesheet";
    link.href = href;
    const done = new Promise((ok) => link.onload = link.onerror = ok);
    document.head.insertBefore(link, document.querySelector("style"));
    return done;
  })
);
var ready = (async () => {
  if (!given.sheets && !document.querySelector('link[rel="stylesheet"]'))
    throw new Error(`<${host.tag}> draws with MOGA's own fonts, which the browser version cannot hand to a page yet: open it in the desktop app`);
  await styled;
  const m = await import(
    /* @vite-ignore */
    new URL("component.js", document.baseURI).href
  );
  if (typeof m.default !== "function") throw new Error(`<${host.tag}>: component.js must export default its element class`);
  customElements.define(host.tag, m.default);
  const el = document.createElement(host.tag);
  el.style.width = "100%";
  el.style.height = "100%";
  document.getElementById("stage").appendChild(el);
  return el;
})();
moga.onFrame(async (t, params) => {
  try {
    const el = await ready;
    const props = {};
    for (const [k, p] of Object.entries(host.props)) props[k] = p.default;
    for (const [k, v] of Object.entries(params)) if (!k.startsWith("__")) props[k] = typed(host.props[k]?.type, v);
    const seed = Number(params.__seed) || 1;
    const stage = document.getElementById("stage");
    const waits = [];
    const ctx = {
      theme: host.theme,
      colors,
      ...motion,
      fps: moga.fps,
      frame: Math.round(t * moga.fps),
      // the element's size (the viewport is taller, by the frame marker)
      width: stage.clientWidth,
      height: stage.clientHeight,
      duration: moga.duration,
      seed,
      random: seeded(seed),
      wait: (w) => void waits.push(settled(w)),
      src
    };
    el.renderAt?.(t, props, ctx);
    void document.body.offsetWidth;
    if (document.fonts.status === "loading") waits.push(document.fonts.ready.then(() => {
    }));
    await Promise.all(waits);
  } catch (err) {
    document.documentElement.dataset.mogaComponentError = `<${host.tag}>: ${err instanceof Error ? err.message : String(err)}`;
    throw err;
  }
});
