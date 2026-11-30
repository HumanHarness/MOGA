// MOGA rules, data level (DP3). Reads a compiled document from core.ts; never renders.
// Render-level rules that need real layout live in runtime/inspect.ts.
import { isRef, isColor, easeSpec } from './core.ts';
import type { Compiled, CompiledLayer, Components, Issue, PropSchema, Severity } from './types.ts';

export type { Issue, Severity };
type Where = { scene?: string; layer?: string; t?: number };
// Every rule has an id, a severity and a fix hint, so an agent can act on the report without a human.
export const RULES: Record<string, { sev: Severity; doc: string }> = {
  'token/unresolved': { sev: 'error', doc: 'A {token} reference does not exist in the token set.' },
  'token/raw-color': { sev: 'warn', doc: 'Colour literal instead of a design token. Use {md.sys.color.*} so themes and the M3 kit drive it.' },
  'token/raw-ease': { sev: 'warn', doc: 'Inline spring or easing instead of a {md.sys.motion.spring.*} token.' },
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
  'i18n/missing': { sev: 'warn', doc: 'A readable string has no translation in the language being checked; it falls back to the source language.' },
  'component/unknown': { sev: 'error', doc: 'A component layer names a tag the component kit does not have.' },
  'component/prop': { sev: 'error', doc: 'A component prop is not in its schema, or its value has the wrong type or is not an allowed value.' },
};

// Every prop a component layer sets: attrs{}, "attr:<name>" props, and keyframes on "attr:<name>".
function componentProps(l: CompiledLayer): [string, unknown, string][] {
  const out: [string, unknown, string][] = [];
  for (const [k, v] of Object.entries((l.props.attrs as Record<string, unknown>) || {})) out.push([k, v, `attrs.${k}`]);
  for (const [k, v] of Object.entries(l.props)) if (k.startsWith('attr:')) out.push([k.slice(5), v, k]);
  l.anim.forEach((seg, j) => {
    if (!seg.prop.startsWith('attr:')) return;
    for (const v of [seg.from, seg.to]) if (v !== undefined) out.push([seg.prop.slice(5), v, `anim[${j}].${seg.prop}`]);
  });
  return out;
}

function badValue(v: unknown, s: PropSchema): string | null {
  if (s.type === 'number' && !(typeof v === 'number' || (typeof v === 'string' && v.trim() !== '' && !isNaN(Number(v))))) return 'is not a number';
  if (s.type === 'boolean' && typeof v !== 'boolean' && v !== 'true' && v !== 'false') return 'is not true or false';
  if (s.type === 'array' && !Array.isArray(v) && typeof v !== 'string') return 'is not a list';
  if (s.enum && !s.enum.includes(String(v))) return `is not one of ${s.enum.join(', ')}`;
  return null;
}

export function lintDoc(c: Compiled, opts: { maxHold?: number; components?: Components } = {}): Issue[] {
  const maxHold = opts.maxHold || 3;
  const issues: Issue[] = [];
  const add = (rule: string, where: Where, msg: string, fix: string) => issues.push({ rule, severity: RULES[rule].sev, ...where, message: msg, fix });
  const walk = (v: unknown, where: Where, prop: string) => {
    if (typeof v === 'string' && isRef(v) && !c.tokens[v.slice(1, -1)])
      add('token/unresolved', where, `${prop}: ${v} is not a token`, 'Pick an existing token path from tokens.json.');
    if (isColor(v)) add('token/raw-color', where, `${prop}: ${v} is a raw colour`, 'Replace with a {md.sys.color.*} token.');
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
    const busy: [number, number][] = [];
    s.layers.forEach((l) => {
      const L = { scene: s.id, layer: l.id };
      for (const [k, v] of Object.entries(l.props)) walk(v, L, k);
      l.anim.forEach((seg, j) => {
        walk(seg.to, L, `anim[${j}].${seg.prop}`);
        walk(seg.from, L, `anim[${j}].${seg.prop}`);
        if (seg.ease && !isRef(seg.ease) && seg.ease !== 'linear')
          add('token/raw-ease', L, `anim[${j}] uses an inline ease`, 'Use a {md.sys.motion.spring.*} token.');
        const e = easeSpec(seg, c.tokens);
        if (!e) {
          add('token/unresolved', L, `anim[${j}].ease ${JSON.stringify(seg.ease)} does not resolve`, 'Use a {md.sys.motion.spring.*} token.');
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
      if (l.type === 'component' && opts.components) {
        const tag = String(l.props.tag || '');
        const schema = opts.components[tag];
        if (!schema)
          add(
            'component/unknown',
            L,
            `<${tag}> is not in the component kit`,
            `Use one of ${Object.keys(opts.components).slice(0, 6).join(', ')}… (list_components).`,
          );
        else
          for (const [name, v, where] of componentProps(l)) {
            const s = schema.properties[name];
            if (!s) add('component/prop', L, `${where}: <${tag}> has no prop "${name}"`, `Props: ${Object.keys(schema.properties).join(', ')}.`);
            else {
              const why = badValue(v, s);
              if (why)
                add(
                  'component/prop',
                  L,
                  `${where}: ${JSON.stringify(v)} ${why}`,
                  s.description ? `${name}: ${s.description}.` : `Check ${name} in list_components.`,
                );
            }
          }
      }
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
        const shown = len - Math.max(0, inAt) + (c.scenes[i + 1]?.transition?.dur || 0) / 2;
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
      worst: [number, number] = [0, 0];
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
