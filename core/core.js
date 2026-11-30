// mograph core: pure, deterministic evaluation of a motion document.
// Runs unchanged in the browser (window.MG) and in Node (require). No wall clock anywhere.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.MG = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));

  // ---------------------------------------------------------------- springs
  // Unit step response of a mass-spring-damper (m = 1). stiffness k, damping ratio z.
  function spring(s, k, z) {
    if (s <= 0) return 0;
    const w = Math.sqrt(k);
    if (z >= 1) {
      if (z === 1) return 1 - Math.exp(-w * s) * (1 + w * s);
      const r = Math.sqrt(z * z - 1),
        a = -w * (z - r),
        b = -w * (z + r);
      return 1 - (b * Math.exp(a * s) - a * Math.exp(b * s)) / (b - a);
    }
    const wd = w * Math.sqrt(1 - z * z);
    return 1 - Math.exp(-z * w * s) * (Math.cos(wd * s) + ((z * w) / wd) * Math.sin(wd * s));
  }
  // seconds until the response stays within eps of 1 (memoised)
  const settleCache = new Map();
  function settleTime(k, z, eps = 0.001) {
    const key = k + ':' + z + ':' + eps;
    if (settleCache.has(key)) return settleCache.get(key);
    const dt = 1 / 240;
    let last = 0;
    for (let s = 0; s < 10; s += dt) if (Math.abs(1 - spring(s, k, z)) > eps) last = s;
    const out = +(last + dt).toFixed(3);
    settleCache.set(key, out);
    return out;
  }

  // ---------------------------------------------------------------- tokens
  // DTCG tree -> flat map "color.primary" -> { type, value, dark }
  function flattenTokens(tree, prefix = '', out = {}) {
    for (const [k, v] of Object.entries(tree || {})) {
      if (k.startsWith('$')) continue;
      const path = prefix ? prefix + '.' + k : k;
      if (v && typeof v === 'object' && '$value' in v) out[path] = { type: v.$type, value: v.$value, dark: v.$extensions && v.$extensions.dark };
      else if (v && typeof v === 'object') flattenTokens(v, path, out);
    }
    return out;
  }
  const isRef = (v) => typeof v === 'string' && /^\{[^}]+\}$/.test(v);
  function resolve(v, tokens, theme = 'light') {
    if (!isRef(v)) return v;
    const t = tokens[v.slice(1, -1)];
    if (!t) return undefined;
    return theme === 'dark' && t.dark !== undefined ? t.dark : t.value;
  }

  // ---------------------------------------------------------------- colours
  const hex = (h) => {
    h = h.replace('#', '');
    if (h.length === 3)
      h = h
        .split('')
        .map((c) => c + c)
        .join('');
    return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16));
  };
  const toHex = (c) =>
    '#' +
    c
      .map((x) =>
        Math.round(clamp(x, 0, 255))
          .toString(16)
          .padStart(2, '0'),
      )
      .join('');
  const isColor = (v) => typeof v === 'string' && /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.test(v);
  function luminance(c) {
    const [r, g, b] = hex(c).map((x) => {
      x /= 255;
      return x <= 0.03928 ? x / 12.92 : Math.pow((x + 0.055) / 1.055, 2.4);
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  }
  function contrast(a, b) {
    const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p);
    return (x + 0.05) / (y + 0.05);
  }

  // ---------------------------------------------------------------- document
  const LAYER_DEFAULTS = { x: 960, y: 540, w: 0, h: 0, opacity: 1, scale: 1, rotate: 0 };

  // Load: flatten tokens, expand asset references, index scenes. Returns a "compiled" doc.
  function compile(doc, tokenTree) {
    const tokens = flattenTokens(tokenTree);
    const assets = doc.assets || {};
    const scenes = (doc.scenes || []).map((s, i) => ({
      ...s,
      index: i,
      layers: (s.layers || []).map((l) => {
        const a = l.use ? assets[l.use] : null;
        return {
          ...a,
          ...l,
          type: l.type || (a && a.type),
          props: { ...LAYER_DEFAULTS, ...(a && a.props), ...l.props },
          anim: [...((a && a.anim) || []), ...(l.anim || [])],
        };
      }),
    }));
    return { doc, tokens, scenes, meta: { fps: 30, width: 1920, height: 1080, theme: 'light', ...doc.meta } };
  }

  function easeSpec(seg, tokens) {
    const e = seg.ease || '{motion.spring.spatial.default}';
    if (isRef(e)) {
      const t = tokens[e.slice(1, -1)];
      if (t && t.type === 'spring') return { kind: 'spring', k: t.value.stiffness, z: t.value.damping, settle: settleTime(t.value.stiffness, t.value.damping) };
      return null;
    }
    if (e && typeof e === 'object' && e.stiffness) return { kind: 'spring', k: e.stiffness, z: e.damping, settle: settleTime(e.stiffness, e.damping) };
    if (e === 'linear' || (e && e.linear)) {
      const d = (e && e.linear) || seg.dur || 0.5;
      return { kind: 'linear', d, settle: d };
    }
    return null;
  }
  function easeAt(spec, s) {
    if (!spec) return s >= 0 ? 1 : 0;
    if (spec.kind === 'spring') return spring(s, spec.k, spec.z);
    return clamp(s / spec.d);
  }
  function lerp(a, b, p, tokens, theme) {
    a = resolve(a, tokens, theme);
    b = resolve(b, tokens, theme);
    if (typeof a === 'number' && typeof b === 'number') return a + (b - a) * p;
    if (isColor(a) && isColor(b)) {
      const x = hex(a),
        y = hex(b);
      return toHex(x.map((v, i) => v + (y[i] - v) * p));
    }
    return p < 0.5 ? a : b;
  }

  // Props of one layer at scene-local time `lt` (seconds since scene start), tokens resolved.
  function layerProps(layer, lt, c, theme) {
    theme = theme || c.meta.theme;
    const out = {};
    for (const [k, v] of Object.entries(layer.props)) out[k] = resolve(v, c.tokens, theme);
    const byProp = {};
    for (const seg of layer.anim) (byProp[seg.prop] = byProp[seg.prop] || []).push(seg);
    for (const [prop, segs] of Object.entries(byProp)) {
      segs.sort((a, b) => a.at - b.at);
      let v = segs[0].from !== undefined ? segs[0].from : layer.props[prop];
      for (const seg of segs) {
        if (lt < seg.at) break;
        const from = seg.from !== undefined ? seg.from : v;
        v = lerp(from, seg.to, easeAt(easeSpec(seg, c.tokens), lt - seg.at), c.tokens, theme);
      }
      out[prop] = resolve(v, c.tokens, theme);
    }
    return out;
  }

  // Which scenes are on screen at absolute time t, with their transition progress.
  function scenesAt(c, t) {
    const out = [];
    c.scenes.forEach((s, i) => {
      const next = c.scenes[i + 1];
      const tailEnd = next && next.transition && next.transition.type !== 'cut' ? next.start + (next.transition.dur || 0) : s.end;
      if (t >= s.start && t < tailEnd) {
        const tr = s.transition && s.transition.type !== 'cut' && i > 0 ? s.transition : null;
        const pin = tr ? clamp((t - s.start) / (tr.dur || 0.001)) : 1;
        let pout = 0,
          outType = null;
        if (next && next.transition && next.transition.type !== 'cut' && t >= next.start) {
          pout = clamp((t - next.start) / (next.transition.dur || 0.001));
          outType = next.transition.type;
        }
        out.push({ scene: s, lt: t - s.start, pin, inType: tr && tr.type, pout, outType });
      }
    });
    return out;
  }

  const duration = (c) => Math.max(0, ...c.scenes.map((s) => s.end));

  return { spring, settleTime, flattenTokens, resolve, isRef, compile, easeSpec, layerProps, scenesAt, duration, contrast, isColor, clamp };
});
