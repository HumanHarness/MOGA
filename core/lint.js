// MOGA rules, data level (DP3). Reads a compiled document from core.js; never renders.
// Render-level rules that need real layout live in runtime/inspect.js.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./core.js'));
  else root.MGLint = factory(root.MG);
})(typeof self !== 'undefined' ? self : this, function (MG) {
  'use strict';
  const { isRef, isColor, easeSpec } = MG;
  // Every rule has an id, a severity and a fix hint, so an agent can act on the report without a human.
  const RULES = {
    'token/unresolved': { sev: 'error', doc: 'A {token} reference does not exist in the token set.' },
    'token/raw-color': { sev: 'warn', doc: 'Colour literal instead of a design token. Use {color.*} so themes and the M3 kit drive it.' },
    'token/raw-ease': { sev: 'warn', doc: 'Inline spring or easing instead of a {motion.spring.*} token.' },
    'timeline/gap': { sev: 'error', doc: 'Scenes must tile the timeline with no gap or overlap.' },
    'timeline/off-frame': { sev: 'warn', doc: 'A time falls between frames; it was snapped to the nearest frame.' },
    'timeline/beat': { sev: 'warn', doc: 'Scene boundary is not on the beat grid (meta.bpm).' },
    'continuity/hard-cut': { sev: 'warn', doc: 'Unmotivated hard cut. Give the scene a transition (fade, push, zoom).' },
    'motion/unsettled': { sev: 'error', doc: 'A spring is still moving when its scene ends; the cut will clip the motion.' },
    'motion/dead-hold': { sev: 'warn', doc: 'Nothing moves for longer than the max hold (3 s). Add a moving hold or cut sooner.' },
    'text/reading-time': { sev: 'warn', doc: 'Text is not on screen long enough to be read.' },
    'layout/safe-area': { sev: 'warn', doc: 'Layer sits outside the 90% title-safe area once settled.' },
    'layout/text-overlap': { sev: 'error', doc: 'Two visible text layers overlap.' },
    'layout/overflow': { sev: 'error', doc: 'Text overflows its box.' },
    'a11y/contrast': { sev: 'warn', doc: 'Text contrast against what is behind it is below 4.5:1.' },
  };

  function lintDoc(c, opts = {}) {
    const maxHold = opts.maxHold || 3;
    const issues = [];
    const add = (rule, where, msg, fix) => issues.push({ rule, severity: RULES[rule].sev, ...where, message: msg, fix });
    const walk = (v, where, prop) => {
      if (isRef(v) && !c.tokens[v.slice(1, -1)])
        add('token/unresolved', where, `${prop}: ${v} is not a token`, 'Pick an existing token path from tokens.json.');
      if (isColor(v)) add('token/raw-color', where, `${prop}: ${v} is a raw colour`, 'Replace with a {color.*} token.');
    };
    for (const o of c.offFrame || [])
      add(
        'timeline/off-frame',
        { scene: o.scene, ...(o.layer ? { layer: o.layer } : {}) },
        `${o.field} ${JSON.stringify(o.value)} is ${(Math.abs(o.off) * 1000).toFixed(1)} ms off a frame (${c.meta.fps} fps)`,
        `Use "${o.frame}f" or ${(o.frame / c.meta.fps).toFixed(3)}.`,
      );
    let cursor = 0; // frames
    c.scenes.forEach((s, i) => {
      const W = { scene: s.id };
      if (s.startFrame !== cursor)
        add('timeline/gap', W, `scene starts at frame ${s.startFrame}, previous ended at frame ${cursor}`, `Set start to "${cursor}f".`);
      cursor = s.endFrame;
      if (c.meta.bpm) {
        const beat = 60 / c.meta.bpm;
        for (const edge of [s.start, s.end]) {
          const off = Math.abs(edge / beat - Math.round(edge / beat)) * beat;
          if (off > 0.5 / c.meta.fps)
            add('timeline/beat', W, `edge ${edge}s is ${(off * 1000).toFixed(0)} ms off the beat`, `Snap to ${(Math.round(edge / beat) * beat).toFixed(3)}s.`);
        }
      }
      if (i > 0 && (!s.transition || s.transition.type === 'cut'))
        add('continuity/hard-cut', W, 'hard cut into this scene', 'Add transition: { type: "fade", dur: 0.4 } or a push/zoom.');
      const len = s.end - s.start;
      const busy = [];
      s.layers.forEach((l) => {
        const L = { scene: s.id, layer: l.id };
        for (const [k, v] of Object.entries(l.props)) walk(v, L, k);
        l.anim.forEach((seg, j) => {
          walk(seg.to, L, `anim[${j}].${seg.prop}`);
          walk(seg.from, L, `anim[${j}].${seg.prop}`);
          if (seg.ease && !isRef(seg.ease) && seg.ease !== 'linear')
            add('token/raw-ease', L, `anim[${j}] uses an inline ease`, 'Use a {motion.spring.*} token.');
          const e = easeSpec(seg, c.tokens);
          if (!e) {
            add('token/unresolved', L, `anim[${j}].ease ${JSON.stringify(seg.ease)} does not resolve`, 'Use a {motion.spring.*} token.');
            return;
          }
          if (seg.at + e.settle > len + 1e-3)
            add(
              'motion/unsettled',
              { ...L, t: s.start + seg.at },
              `${seg.prop} settles at ${(seg.at + e.settle).toFixed(2)}s, scene is ${len.toFixed(2)}s`,
              `Start it by ${(len - e.settle).toFixed(2)}s or use a faster spring.`,
            );
          busy.push([seg.at, seg.at + e.settle]);
        });
        if (l.idle) busy.push([0, len]);
        if (l.type === 'text' && l.props.text) {
          const txt = String(l.props.text);
          const cjk = (txt.match(/[㐀-鿿]/g) || []).length;
          const words = txt
            .replace(/[㐀-鿿]/g, ' ')
            .trim()
            .split(/\s+/)
            .filter(Boolean).length;
          const need = 0.6 + cjk / 7 + words / 3.5;
          const inAt = Math.min(...l.anim.filter((a) => a.prop === 'opacity').map((a) => a.at), 0) || 0;
          const shown = len - Math.max(0, inAt) + ((c.scenes[i + 1] && c.scenes[i + 1].transition && c.scenes[i + 1].transition.dur) || 0) / 2;
          if (shown < need)
            add(
              'text/reading-time',
              L,
              `"${txt.slice(0, 24)}" is on screen ${shown.toFixed(1)}s, needs ~${need.toFixed(1)}s`,
              'Lengthen the scene or shorten the copy.',
            );
        }
      });
      // dead holds: longest gap with no motion in the scene
      busy.sort((a, b) => a[0] - b[0]);
      let edge = s.transition && s.transition.dur ? s.transition.dur : 0,
        worst = [0, 0];
      for (const [a, b] of busy) {
        if (a - edge > worst[1] - worst[0]) worst = [edge, a];
        edge = Math.max(edge, b);
      }
      if (len - edge > worst[1] - worst[0]) worst = [edge, len];
      if (worst[1] - worst[0] > maxHold)
        add(
          'motion/dead-hold',
          { scene: s.id, t: s.start + worst[0] },
          `static for ${(worst[1] - worst[0]).toFixed(1)}s (${worst[0].toFixed(1)}–${worst[1].toFixed(1)}s)`,
          'Add an idle drift ("idle": true) or a slow push, or shorten the scene.',
        );
    });
    return issues;
  }

  return { lintDoc, RULES };
});
