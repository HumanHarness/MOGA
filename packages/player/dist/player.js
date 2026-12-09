// @moga/player 0.3.0: plays a MOGA component outside MOGA (https://trymoga.app). MIT License, (c) 2026 HumanHarness.
// Built from packages/player/player.ts in github.com/humanharness/moga; the spec it follows is docs/motion-spec.md there.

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

// packages/player/motion-tokens.json
var motion_tokens_default = {
  "md.sys.motion.duration.extra-long-1": {
    type: "duration",
    value: "700ms"
  },
  "md.sys.motion.duration.extra-long-2": {
    type: "duration",
    value: "800ms"
  },
  "md.sys.motion.duration.extra-long-3": {
    type: "duration",
    value: "900ms"
  },
  "md.sys.motion.duration.extra-long-4": {
    type: "duration",
    value: "1000ms"
  },
  "md.sys.motion.duration.long-1": {
    type: "duration",
    value: "450ms"
  },
  "md.sys.motion.duration.long-2": {
    type: "duration",
    value: "500ms"
  },
  "md.sys.motion.duration.long-3": {
    type: "duration",
    value: "550ms"
  },
  "md.sys.motion.duration.long-4": {
    type: "duration",
    value: "600ms"
  },
  "md.sys.motion.duration.medium-1": {
    type: "duration",
    value: "250ms"
  },
  "md.sys.motion.duration.medium-2": {
    type: "duration",
    value: "300ms"
  },
  "md.sys.motion.duration.medium-3": {
    type: "duration",
    value: "350ms"
  },
  "md.sys.motion.duration.medium-4": {
    type: "duration",
    value: "400ms"
  },
  "md.sys.motion.duration.short-1": {
    type: "duration",
    value: "50ms"
  },
  "md.sys.motion.duration.short-2": {
    type: "duration",
    value: "100ms"
  },
  "md.sys.motion.duration.short-3": {
    type: "duration",
    value: "150ms"
  },
  "md.sys.motion.duration.short-4": {
    type: "duration",
    value: "200ms"
  },
  "md.sys.motion.easing.emphasized": {
    type: "cubicBezier",
    value: [
      0.2,
      0,
      0,
      1
    ]
  },
  "md.sys.motion.easing.emphasized-accelerate": {
    type: "cubicBezier",
    value: [
      0.3,
      0,
      0.8,
      0.15
    ]
  },
  "md.sys.motion.easing.emphasized-decelerate": {
    type: "cubicBezier",
    value: [
      0.05,
      0.7,
      0.1,
      1
    ]
  },
  "md.sys.motion.easing.linear": {
    type: "cubicBezier",
    value: [
      0,
      0,
      1,
      1
    ]
  },
  "md.sys.motion.easing.standard": {
    type: "cubicBezier",
    value: [
      0.2,
      0,
      0,
      1
    ]
  },
  "md.sys.motion.easing.standard-accelerate": {
    type: "cubicBezier",
    value: [
      0.3,
      0,
      1,
      1
    ]
  },
  "md.sys.motion.easing.standard-decelerate": {
    type: "cubicBezier",
    value: [
      0,
      0,
      0,
      1
    ]
  },
  "md.sys.motion.spring.expressive.effects.default": {
    type: "spring",
    value: {
      stiffness: 1600,
      damping: 1
    }
  },
  "md.sys.motion.spring.expressive.effects.fast": {
    type: "spring",
    value: {
      stiffness: 3800,
      damping: 1
    }
  },
  "md.sys.motion.spring.expressive.effects.slow": {
    type: "spring",
    value: {
      stiffness: 800,
      damping: 1
    }
  },
  "md.sys.motion.spring.expressive.spatial.default": {
    type: "spring",
    value: {
      stiffness: 380,
      damping: 0.8
    }
  },
  "md.sys.motion.spring.expressive.spatial.fast": {
    type: "spring",
    value: {
      stiffness: 800,
      damping: 0.6
    }
  },
  "md.sys.motion.spring.expressive.spatial.slow": {
    type: "spring",
    value: {
      stiffness: 200,
      damping: 0.8
    }
  },
  "md.sys.motion.spring.standard.effects.default": {
    type: "spring",
    value: {
      stiffness: 1600,
      damping: 1
    }
  },
  "md.sys.motion.spring.standard.effects.fast": {
    type: "spring",
    value: {
      stiffness: 3800,
      damping: 1
    }
  },
  "md.sys.motion.spring.standard.effects.slow": {
    type: "spring",
    value: {
      stiffness: 800,
      damping: 1
    }
  },
  "md.sys.motion.spring.standard.spatial.default": {
    type: "spring",
    value: {
      stiffness: 700,
      damping: 0.9
    }
  },
  "md.sys.motion.spring.standard.spatial.fast": {
    type: "spring",
    value: {
      stiffness: 1400,
      damping: 0.9
    }
  },
  "md.sys.motion.spring.standard.spatial.slow": {
    type: "spring",
    value: {
      stiffness: 300,
      damping: 0.9
    }
  },
  "video.motion.ease.char": {
    type: "curve",
    value: {
      curve: "out(3)",
      dur: 0.4
    }
  },
  "video.motion.ease.draw": {
    type: "curve",
    value: {
      curve: "inOutQuad",
      dur: 0.9
    }
  },
  "video.motion.ease.enter": {
    type: "curve",
    value: {
      curve: "out(3)",
      dur: 0.7
    }
  },
  "video.motion.ease.fade": {
    type: "curve",
    value: {
      curve: "out(2)",
      dur: 0.5
    }
  },
  "video.motion.ease.fade-slow": {
    type: "curve",
    value: {
      curve: "out(2)",
      dur: 0.9
    }
  },
  "video.motion.ease.pop": {
    type: "curve",
    value: {
      curve: "outBack(1.4)",
      dur: 0.6
    }
  },
  "video.motion.ease.shift": {
    type: "transition",
    value: {
      bezier: [
        0.85,
        0.1,
        0.05,
        0.9
      ],
      dur: 0.93
    }
  },
  "video.motion.spring.glide": {
    type: "spring",
    value: {
      stiffness: 300,
      damping: 1.5
    }
  },
  "video.motion.spring.soft": {
    type: "spring",
    value: {
      stiffness: 100,
      damping: 1
    }
  }
};

// packages/player/player.ts
var MOTION = motion_tokens_default;
function defineMotion(tag, component, schema) {
  return {
    tag,
    schema,
    mount: (host, o = {}) => mount(host, tag, component, schema, o)
  };
}
function mount(host, tag, component, schema, o = {}) {
  if (!customElements.get(tag)) customElements.define(tag, component);
  let opts = {
    width: 1920,
    height: 1080,
    duration: 0,
    fps: 30,
    seed: 1,
    loop: true,
    ...o
  };
  const el = document.createElement(tag);
  el.style.cssText = `position:absolute;left:0;top:0;width:${opts.width}px;height:${opts.height}px`;
  if (getComputedStyle(host).position === "static") host.style.position = "relative";
  host.append(el);
  let fitting;
  const fit = () => {
    if (!opts.fit) {
      el.style.transform = "";
      return;
    }
    if (!fitting && typeof ResizeObserver !== "undefined") (fitting = new ResizeObserver(fit)).observe(host);
    const s = host.clientWidth / opts.width;
    el.style.transformOrigin = "0 0";
    el.style.transform = `scale(${s})`;
    host.style.height = opts.height * s + "px";
  };
  const waits = /* @__PURE__ */ new Set();
  const theme = () => opts.theme ?? (matchMedia?.("(prefers-color-scheme: dark)").matches ? "dark" : "light");
  let tokens = {};
  let ctx;
  let props = {};
  const specs = /* @__PURE__ */ new Map();
  function setup() {
    const th = theme();
    tokens = { ...opts.preset?.tokens, ...MOTION };
    host.dataset.theme = th;
    host.style.colorScheme = th;
    const colors = {};
    for (const [path, t2] of Object.entries(opts.preset?.tokens ?? {})) {
      const v = th === "dark" && t2.dark !== void 0 ? t2.dark : t2.value;
      if (t2.type === "color") colors[path] = String(v);
      if (typeof v === "string" || typeof v === "number")
        host.style.setProperty("--" + path.replace(/\./g, "-"), typeof v === "number" && t2.type === "dimension" ? v + "px" : String(v));
    }
    if (opts.preset?.css && !document.querySelector(`style[data-moga-preset="${opts.preset.name}"]`)) {
      const s = document.createElement("style");
      s.dataset.mogaPreset = opts.preset.name;
      s.textContent = opts.preset.css;
      document.head.append(s);
    }
    const token = (name) => {
      const path = name.replace(/^\{|\}$/g, "");
      const t2 = tokens[path];
      if (t2) return th === "dark" && t2.dark !== void 0 ? t2.dark : t2.value;
      const css = getComputedStyle(el).getPropertyValue("--" + path.replace(/\./g, "-")).trim();
      return /^-?[\d.]+px$/.test(css) ? parseFloat(css) : css || void 0;
    };
    const resolve2 = (v) => typeof v === "string" && /^\{[^}]+\}$/.test(v) ? token(v) ?? v : v;
    const progress = (ease, s, dur) => {
      const key = typeof ease === "string" && dur === void 0 ? ease : JSON.stringify([ease, dur]);
      if (!specs.has(key)) specs.set(key, easeSpec({ ease, dur }, tokens));
      return easeAt(specs.get(key), s);
    };
    ctx = {
      theme: th,
      fps: opts.fps,
      width: opts.width,
      height: opts.height,
      duration: opts.duration,
      seed: opts.seed,
      random: seeded(opts.seed),
      colors,
      ease: progress,
      tween: (a, b, ease, s, dur) => {
        const x = resolve2(a), y = resolve2(b);
        return typeof x === "number" || isColor(x) ? mixValue(x, y, progress(ease, s, dur), {}, th) : progress(ease, s, dur) < 0.5 ? x : y;
      },
      token,
      wait: (w) => {
        const p = settled(w).then(() => void waits.delete(p));
        waits.add(p);
      }
    };
    props = {};
    for (const [k, s] of Object.entries(schema.properties)) props[k] = s.default;
    Object.assign(props, opts.props);
    for (const [k, v] of Object.entries(props)) {
      const type = schema.properties[k]?.type;
      const r = resolve2(v);
      props[k] = type === "number" ? Number(r) : type === "boolean" ? r === true || r === "true" : r;
    }
  }
  let t = 0, raf = 0, from = 0;
  const draw = () => el.renderAt?.(t, props, { ...ctx, frame: Math.round(t * opts.fps) });
  const seek = (s) => {
    t = s;
    draw();
  };
  const tick = (now) => {
    let s = (now - from) / 1e3;
    if (opts.loop && opts.duration > 0) s %= opts.duration;
    else if (opts.duration > 0 && s >= opts.duration) {
      seek(opts.duration);
      raf = 0;
      return;
    }
    seek(s);
    raf = requestAnimationFrame(tick);
  };
  setup();
  fit();
  draw();
  return {
    element: el,
    seek,
    frame: (n) => seek(n / opts.fps),
    play() {
      if (raf) return;
      from = performance.now() - t * 1e3;
      raf = requestAnimationFrame(tick);
    },
    pause() {
      cancelAnimationFrame(raf);
      raf = 0;
    },
    set(o2) {
      opts = { ...opts, ...o2 };
      specs.clear();
      setup();
      fit();
      draw();
    },
    get time() {
      return t;
    },
    async ready() {
      do
        await Promise.all([...waits, document.fonts?.ready]);
      while (waits.size);
    },
    destroy() {
      cancelAnimationFrame(raf);
      fitting?.disconnect();
      el.remove();
    }
  };
}
export {
  defineMotion,
  mount
};
