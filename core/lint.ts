// MOGA rules, data level (DP3). Reads a compiled document from core.ts; never renders.
// Render-level rules that need real layout live in runtime/inspect.ts.
import {
  isRef,
  isColor,
  easeSpec,
  curveStats,
  springFeel,
  unitDelays,
  resolve,
  typeTimes,
  BASE_LIMITS,
  CAMERA_ID,
  groupOf,
  inGroupTime,
  siblingGroups,
} from './core.ts';
import { depthIssues } from './depth.ts';
import { cropOf } from './fit.ts';
import { flightIssues } from './flight-lint.ts';
import { COMPOSITION_ICONS, LABELS, inlineCompositions, isCompositionIcon, isLabel } from './labels.ts';
import type { Compiled, CompiledLayer, Components, Issue, MotionLimits, MotionRole, PropSchema, Severity } from './types.ts';

export type { Issue, Severity };
type Where = { layer?: string; t?: number };
// Every rule has an id, a severity and a fix hint, so an agent can act on the report without a human.
export const RULES: Record<string, { sev: Severity; doc: string }> = {
  'token/unresolved': { sev: 'error', doc: 'A {token} reference does not exist in the token set.' },
  'token/raw-color': { sev: 'warn', doc: 'Colour literal instead of a design token. Use {md.sys.color.*} so themes and the M3 scheme drive it.' },
  'token/theme-object': {
    sev: 'error',
    doc: 'A value written as { light, dark }: the stage reads one string and drops it. Light and dark come from a token (its dark value), so use a {token} ref.',
  },
  'token/raw-size': {
    sev: 'review',
    doc: 'A size written as a number that a size token already holds (a font size of 48 that is {video.type.headline}): use the token, so changing it reaches every place that uses it.',
  },
  'token/raw-ease': { sev: 'warn', doc: 'Inline spring or easing instead of a {md.sys.motion.spring.*} token.' },
  'timeline/gap': { sev: 'error', doc: 'Scenes must tile the timeline with no gap or overlap (a group over the same frames as the one before it is a layer).' },
  'composition/label': {
    sev: 'error',
    doc: "A composition's label or icon (meta.label, meta.icon, or an inline one's label and icon) is not one of core/labels.ts: the Studio cannot colour it.",
  },
  'timeline/off-frame': { sev: 'warn', doc: 'A time falls between frames; it was snapped to the nearest frame.' },
  'timeline/beat': { sev: 'warn', doc: 'Scene boundary is not on the beat grid (meta.bpm).' },
  'continuity/hard-cut': {
    sev: 'review',
    doc: 'Hard cut with no transition. Fine when the taste wants it; otherwise give the group a transition (fade, push, zoom).',
  },
  'motion/unsettled': { sev: 'error', doc: 'A spring is still moving when its group (or the composition) ends; the cut will clip the motion.' },
  'motion/dead-hold': {
    sev: 'review',
    doc: "Nothing moves for longer than the taste's maxHold (3 s by default). Add a moving hold or cut sooner, or confirm the stillness is meant.",
  },
  'depth/subject-lost': {
    sev: 'warn',
    doc: 'The element the camera follows (its focus names it) is on and yet out of the frame: the follow lags behind a fast take-off or pushes in so close that it loses what it follows. Aim the follow a little ahead, or keep the camera further back.',
  },
  'depth/lens-sweep': {
    sev: 'review',
    doc: 'Something still on screen passes right by the camera and fills much of the frame: it sweeps the lens as one huge blur and is gone (a shot the camera flies through). Fine as a brief whoosh; if it hides what the viewer follows, fade it out or move it aside before the camera reaches it.',
  },
  'motion/jolt': {
    sev: 'warn',
    doc: "A moving element's speed jumps from one frame to the next. Real things speed up and brake smoothly, like a car: ease the move, and change a path before its speed is laid along it, never after.",
  },
  'motion/inertia': {
    sev: 'warn',
    doc: 'Something appears over a moving element to carry on from it (a shape taking over a playhead, a line growing out of a progress bar) and leaves against that motion. It reads as a jump: leave the way the old one was going, and turn on an arc.',
  },
  'motion/unknown-preset': { sev: 'error', doc: 'A layer uses a motion preset the style and TASTE.md do not define.' },
  'depth/focus-unknown': { sev: 'error', doc: 'A camera focus follows "@<element>", and no element of the composition has that id or name.' },
  'depth/out-of-focus': {
    sev: 'warn',
    doc: 'For a while everything on screen in a depth space is out of focus: the camera focus sits on nothing the shot shows (often "@<element>" left on an element that has gone).',
  },
  'depth/card-unknown': {
    sev: 'error',
    doc: 'An element is on a card (card) that names no other element of its group, or an element that is itself on a card.',
  },
  'depth/shared-look': {
    sev: 'warn',
    doc: 'A nested composition that shares the space it is in (space "shared") has its own camera, ground, transition or adjustment element, which it does not draw.',
  },
  'motion/hand-keyed': {
    sev: 'review',
    doc: "Keyframes written by hand instead of a motion preset, so the style's rules know less about them. Confirm, or use a preset (list_motion).",
  },
  'motion/linear': { sev: 'warn', doc: 'Linear timing outside a progress preset. Real things ease in and out (slow in, slow out); use a spring.' },
  'motion/overshoot': { sev: 'warn', doc: "A spring swings past its target more than the preset's role allows; opacity and colour never overshoot." },
  'motion/slow-settle': { sev: 'warn', doc: 'A move takes longer to settle than its role allows (exits are quicker than entrances).' },
  'motion/too-fast': { sev: 'warn', doc: 'An edge moves faster than the speed limit; it strobes at video frame rates and the eye cannot follow it.' },
  'motion/block-text': {
    sev: 'review',
    doc: 'A headline (48 px or more, 4 characters or more) enters as one block. Text in the reference enters letter by letter; split it and use chars-in, chars-rise or chars-focus.',
  },
  'motion/early': { sev: 'warn', doc: 'A layer starts moving in the first half of the transition into its group, before the eye has landed on the new shot.' },
  'continuity/early-transition': {
    sev: 'warn',
    doc: 'The transition out of a group starts while its last entrance is still landing (less than 0.4 s after it settles), so the cut shows up before the shot has been seen.',
  },
  'continuity/handoff': {
    sev: 'error',
    doc: 'Something new comes in on top of something that is still leaving: its box covers part of a layer that is fading out, and both can be seen. Let the old one go first, or bring the new one in elsewhere.',
  },
  'copy/product-name': {
    sev: 'error',
    doc: "A string names a placeholder or another product's brand instead of the project's product (moga.json forbiddenNames).",
  },
  'text/typing-speed': {
    sev: 'warn',
    doc: 'Typing runs outside 10–25 characters a second: slower drags, faster reads as a paste. Use "typing": { "at", "cps" } for a human cadence.',
  },
  'interaction/cursor-target': {
    sev: 'error',
    doc: "A pointer (clicks) must press an element of its group that presses (attr:pressed or a press preset), with its hotspot inside that layer's box at the press.",
  },
  'layout/badge': {
    sev: 'warn',
    doc: 'A layer pinned to another (on) hangs off it by more than half its own size, or names an element that is not in its group.',
  },
  'token/surface': {
    sev: 'warn',
    doc: "A background is not one of the product's fill colours ({md.sys.color.surface*}, containers, key colours), e.g. a raw hex that nearly matches one.",
  },
  'motion/weak-blur': {
    sev: 'review',
    doc: 'A blur move peaks under 4 px (at 1080p): too little to read as a blur at all. The reference defocuses characters by about 10 px and shots by about 40 px.',
  },
  'motion/shape-morph': {
    sev: 'warn',
    doc: 'A shape grows and shrinks its corner radius within a second (L-5). A press is a state layer plus a squish; the shape stays put.',
  },
  'motion/stagger': { sev: 'warn', doc: 'Two layers enter together. Overlapping action: start entrances one after another.' },
  'motion/exit-slower': { sev: 'warn', doc: 'A layer leaves more slowly than it arrived. Exits are quicker than entrances.' },
  'text/reading-time': { sev: 'warn', doc: 'Text is not on screen long enough to be read.' },
  'layout/safe-area': { sev: 'warn', doc: 'Layer sits outside the 90% title-safe area once settled.' },
  'layout/text-overlap': { sev: 'error', doc: 'Two visible text layers overlap.' },
  'layout/collision': {
    sev: 'error',
    doc: 'Two visible layers at rest partly overlap (neither contains the other). Overlap while either is moving is not checked.',
  },
  'layout/frame-fill': {
    sev: 'review',
    doc: 'At rest, everything on screen covers under a fifth of the frame and no text reaches 72 px: a mostly empty shot. Bring the subject closer.',
  },
  'layout/crowded': { sev: 'warn', doc: 'Two visible layers at rest sit side by side less than 8 px apart (at 1080p).' },
  'text/too-small': {
    sev: 'error',
    doc: 'Text (a text layer or the text inside a component) renders below 20 px at 1080p; a warning below 24 px (16 px when watched at 720p).',
  },
  'layout/overflow': { sev: 'error', doc: 'Text overflows its box, or is cut off or hangs off its card inside a component.' },
  'a11y/contrast': { sev: 'warn', doc: 'Text contrast against what is behind it is below 4.5:1.' },
  'i18n/missing': { sev: 'warn', doc: 'A readable string has no translation in the language being checked; it falls back to the source language.' },
  'component/unknown': { sev: 'error', doc: 'A component layer names a tag the project has no component for (components/<tag>/).' },
  'media/missing': { sev: 'error', doc: 'An element shows a file that is gone from where it was: relink_media it, or refetch_media.' },
  'media/unknown': { sev: 'error', doc: 'An element names a file by an id ("media:<id>") the project does not have, so it shows nothing.' },
  'component/build': {
    sev: 'error',
    doc: "A project component's source does not build (TypeScript, JSX or an import it cannot find), so its layers draw nothing.",
  },
  'example/repeat': { sev: 'error', doc: 'An element a person marked as a bad example is back, unchanged.' },
  'component/prop': { sev: 'error', doc: 'A component prop is not in its schema, or its value has the wrong type or is not an allowed value.' },
  'adjustment/code-beneath': {
    sev: 'error',
    doc: "A code element drawn before an adjustment element: the grade reads back what is under it, and a code element's sandboxed page cannot be read back, so it does not show. Put it after the adjustment element.",
  },
  'composition/missing': { sev: 'error', doc: 'A composition layer names a composition the project does not have; it draws nothing.' },
  'code/empty': { sev: 'error', doc: 'A code layer has no page (props.html), or no box (w × h) to draw it in; it shows nothing.' },
  'code/network': {
    sev: 'warn',
    doc: 'A code layer loads something over the network (an http(s) URL): renders then depend on that server being up and unchanged. Import the file into media/ and load "/media/<file>".',
  },
  'code/clock': {
    sev: 'review',
    doc: 'A code layer runs on its own clock (requestAnimationFrame, timers): it renders frame-exact by stepping from its start, so scrubbing back replays it. Set window.seek(t) when the page can draw any time directly.',
  },
  'composition/crop': { sev: 'error', doc: "A nested composition's crop is not a region inside its frame (x, y, w, h in its own pixels)." },
  'composition/stretched': { sev: 'warn', doc: 'A nested composition is stretched (fit: fill) into a box of another shape, so its picture is distorted.' },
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

/** The M3 Expressive elements MOGA shipped until they became packages (packages/m3e, on MOGA Hub as @m3e/<name>): a project made before then names
 * them with no components/ of its own, and MOGA draws none of them. */
const FORMER_KIT = new Set(['m3e-shape', 'm3e-button', 'm3e-icon-button', 'm3e-chip', 'm3e-list', 'm3e-text-field', 'm3e-loading-indicator']);
const EFFECT_PROPS = /^(opacity|char:opacity|blur|char:blur|color|fill|background)$/;
const pct = (v: number) => (v * 100).toFixed(1) + ' %';

/** One keyframed move of a layer with its curve measured: what the motion rules audit and list_motion reports. */
export type Move = {
  t: number;
  prop: string;
  preset?: string;
  role?: MotionRole;
  ease: string;
  from: number | string;
  to: number | string;
  /** Curve shape (spring, cubic bezier or linear), or null when the ease does not resolve. */
  curve:
    | (ReturnType<typeof curveStats> & {
        kind: 'spring' | 'linear' | 'bezier' | 'curve';
        curve?: string;
        stiffness?: number;
        damping?: number;
        bounce?: number;
        dur?: number;
        bezier?: number[];
      })
    | null;
  /** Fastest an edge travels during the move, px/s at 1080p (0 for props that do not move an edge). */
  peakSpeed: number;
};
/** Seconds between a split text's first unit starting and its last one starting. */
export function unitTail(l: CompiledLayer, c: Compiled): number {
  if (!l.props.split) return 0;
  const text = String(resolve(l.props.text, c.tokens) ?? '');
  const n = l.props.split === 'word' ? text.split(/\s+/).filter(Boolean).length : Array.from(text.replace(/\s+/g, '')).length;
  return Math.max(0, ...unitDelays(l.props, n, c.tokens));
}
export function layerMoves(c: Compiled, l: CompiledLayer, sceneStart: number): Move[] {
  const px = c.meta.height / 1080;
  const value = (v: unknown) => Number(resolve(v, c.tokens));
  const size = Math.max(value(l.props.w) || 0, value(l.props.h) || 0);
  const last: Record<string, number> = {};
  return [...l.anim]
    .sort((a, b) => a.at - b.at)
    .map((seg): Move => {
      const e = easeSpec(seg, c.tokens);
      const from = seg.from !== undefined ? value(seg.from) : (last[seg.prop] ?? value(l.props[seg.prop]));
      const to = value(seg.to);
      last[seg.prop] = to;
      const curve = e && {
        kind: e.kind,
        ...(e.kind === 'spring'
          ? { stiffness: e.k, damping: e.z, ...springFeel(e.k, e.z) }
          : e.kind === 'bezier'
            ? { bezier: e.p }
            : e.kind === 'curve'
              ? { curve: e.name, dur: e.d }
              : {}),
        ...curveStats(e),
      };
      // how far an edge travels: position directly, size from the centre, scale over the element's size
      const d = Math.abs(to - from);
      // a camera zoom moves the frame edge by the change times half the frame width
      const dist = /^(x|y|char:y)$/.test(seg.prop)
        ? d
        : /^(w|h)$/.test(seg.prop)
          ? d / 2
          : seg.prop === 'scale'
            ? (d * size) / 2
            : seg.prop === 'zoom'
              ? (d * c.meta.width) / 2
              : 0;
      const speed = curve && Number.isFinite(dist) ? (dist * curve.peak) / px : 0;
      return {
        t: +(sceneStart + seg.at).toFixed(3),
        prop: seg.prop,
        ...(seg.preset ? { preset: seg.preset, role: seg.role } : {}),
        ease: typeof seg.ease === 'string' ? seg.ease : seg.ease ? JSON.stringify(seg.ease) : '(default)',
        from: Number.isFinite(from) ? +from.toFixed(3) : String(seg.from),
        to: Number.isFinite(to) ? +to.toFixed(3) : String(seg.to),
        curve,
        peakSpeed: Math.round(speed),
      };
    });
}

/** When a layer that a pointer clicks is pressed: its first press segment's start (group-local), or null. */
export function pressAt(l: CompiledLayer): number | null {
  // a component's pressed state, or any preset named for a press (press, squish, a project's own press-*)
  const ps = l.anim.filter((g) => (g.prop === 'attr:pressed' && Number(g.to) > 0) || /press|squish/.test(g.preset || '')).map((g) => g.at);
  return ps.length ? Math.min(...ps) : null;
}
// fill roles a shot can sit on: surfaces, containers and the key colours themselves (not on-*, outline or shadow)
const SURFACE = /^md\.sys\.color\.(?!on-|outline|shadow|scrim)[a-z-]+$/;
const rgb = (h: string) => {
  const x = h.length === 4 ? h.replace(/[0-9a-f]/gi, '$&$&').slice(1) : h.slice(1);
  return [0, 2, 4].map((i) => parseInt(x.slice(i, i + 2), 16));
};
// every string a layer shows or carries: props (attrs, label lists) and keyframed values
function strings(v: unknown, out: string[] = []): string[] {
  if (typeof v === 'string') out.push(v);
  else if (Array.isArray(v)) v.forEach((x) => strings(x, out));
  else if (v && typeof v === 'object') Object.values(v).forEach((x) => strings(x, out));
  return out;
}

// the sizes a prop takes, by its name: a type size for a font size, a corner for a radius, a spacing for a gap
const SIZE_FITS: [RegExp, RegExp][] = [
  [/^fontSize$/, /^video\.type\./],
  [/^(radius|cornerRadius|borderRadius)$/, /\.shape\.corner\./],
  [/^(gap|padding|margin)$/, /\.spacing\./],
];

// flight: false leaves out the rules that sample every frame (flightIssues), for a caller that runs them (runFlight)
export function lintDoc(
  c: Compiled,
  opts: { maxHold?: number; components?: Components; limits?: MotionLimits; product?: { name?: string; forbiddenNames?: string[] }; flight?: boolean } = {},
): Issue[] {
  const maxHold = opts.maxHold || 3;
  const lim = opts.limits || BASE_LIMITS;
  const issues: Issue[] = [];
  const add = (rule: string, where: Where, msg: string, fix: string) => issues.push({ rule, severity: RULES[rule].sev, ...where, message: msg, fix });
  // a size the design system or the project names: the project's own first, then the kit's that fit the prop
  const sizeToken = (prop: string, v: number) => {
    const fit = SIZE_FITS.find(([p]) => p.test(prop.replace(/^anim\[\d+\]\./, '')))?.[1];
    if (!fit) return undefined;
    const sizes = Object.entries(c.tokens).filter(([, t]) => (t as { type?: string }).type === 'dimension' && (t as { value?: unknown }).value === v);
    return (sizes.find(([k]) => !/^(md|video|site)\./.test(k)) ?? sizes.find(([k]) => fit.test(k)))?.[0];
  };
  const walk = (v: unknown, where: Where, prop: string) => {
    if (typeof v === 'string' && isRef(v) && !c.tokens[v.slice(1, -1)])
      add('token/unresolved', where, `${prop}: ${v} is not a token`, 'Pick an existing token path from tokens.json.');
    if (isColor(v)) add('token/raw-color', where, `${prop}: ${v} is a raw colour`, 'Replace with a {md.sys.color.*} token.');
    const same = typeof v === 'number' && v > 0 ? sizeToken(prop, v) : undefined;
    if (same) add('token/raw-size', where, `${prop}: ${v} is {${same}}`, `Use "{${same}}", so changing the token changes it here too.`);
    if (v && typeof v === 'object' && !Array.isArray(v) && ('light' in v || 'dark' in v))
      add(
        'token/theme-object',
        where,
        `${prop}: ${JSON.stringify(v)} is not drawn`,
        "Use one {token} ref whose dark value is the dark colour (a site's colours are {site.<name>.*}).",
      );
  };
  // a composition's label and icon are names from a short list (core/labels.ts)
  for (const [where, label, icon] of [
    [{}, c.meta.label, c.meta.icon] as const,
    ...inlineCompositions(c.doc).map((l) => [{ layer: l.id }, l.label, l.icon] as const),
  ]) {
    if (label !== undefined && !isLabel(label))
      add('composition/label', where, `label ${JSON.stringify(label)} is not a colour label`, `Use one of ${LABELS.join(', ')}.`);
    if (icon !== undefined && !isCompositionIcon(icon))
      add('composition/label', where, `icon ${JSON.stringify(icon)} is not a composition icon`, `Use one of ${COMPOSITION_ICONS.join(', ')}.`);
  }
  for (const o of c.offFrame || [])
    add(
      'timeline/off-frame',
      o.layer ? { layer: o.layer } : o.group ? { layer: o.group } : {},
      `${o.field} ${JSON.stringify(o.value)} is ${(Math.abs(o.off) * 1000).toFixed(1)} ms off a frame (${c.meta.fps} fps)`,
      `Use "${o.frame}f" or ${(o.frame / c.meta.fps).toFixed(3)}.`,
    );
  // Each move is audited from its curve: overshoot and settle from the spring, peak speed from spring × distance.
  const auditMotion = (l: CompiledLayer, sceneStart: number, L: Where) => {
    let handKeyed = 0;
    const settle: Partial<Record<MotionRole, number>> = {};
    for (const m of layerMoves(c, l, sceneStart)) {
      if (!m.preset) handKeyed++;
      if (!m.curve) continue;
      const W = { ...L, t: m.t };
      const name = m.preset ? `${m.preset} (${m.role})` : 'hand-keyed';
      // a footage layer's playhead (its "in", keyed linearly to fast-forward a wait) is a clock, not a movement
      const clock = l.type === 'video' && m.prop === 'in';
      if (m.curve.kind === 'linear' && m.role !== 'progress' && !clock)
        add('motion/linear', W, `${name}: ${m.prop} moves at a constant speed`, 'Use a spring token, or a progress preset if it is a progress bar.');
      const allowed = EFFECT_PROPS.test(m.prop) ? 0.005 : m.role ? lim.overshoot[m.role] : Infinity;
      if (m.curve.overshoot > allowed + 1e-4)
        add(
          'motion/overshoot',
          W,
          `${name}: ${m.prop} overshoots ${pct(m.curve.overshoot)} (allowed ${pct(allowed)})`,
          EFFECT_PROPS.test(m.prop)
            ? 'Use an effects spring ({md.sys.motion.spring.*.effects.*}).'
            : 'Use a spring with more damping, e.g. a standard spatial one.',
        );
      if (m.role) {
        settle[m.role] = Math.max(settle[m.role] || 0, m.curve.settle);
        if (m.curve.settle > lim.settle[m.role] + 1e-3)
          add(
            'motion/slow-settle',
            W,
            `${name}: ${m.prop} settles in ${m.curve.settle.toFixed(2)}s (${m.role} allows ${lim.settle[m.role]}s)`,
            'Use a faster spring.',
          );
      }
      if (m.peakSpeed > lim.maxSpeed) {
        const d = Math.abs(Number(m.to) - Number(m.from));
        const ok = (lim.maxSpeed / m.peakSpeed) * d; // the largest change of this prop that keeps under the limit
        const fix =
          m.prop === 'zoom'
            ? `Zoom at most ${ok.toFixed(2)} in one move, or use a slower spring (a camera move this fast needs motion blur to read).`
            : m.prop === 'scale'
              ? `Start from scale ${(Number(m.to) - Math.sign(Number(m.to) - Number(m.from)) * ok).toFixed(2)} instead of ${m.from}, or use a slower spring.`
              : `Move it at most ${Math.floor(ok)} px, or use a slower spring.`;
        add('motion/too-fast', W, `${name}: ${m.prop} peaks at ${m.peakSpeed} px/s (limit ${lim.maxSpeed} px/s at 1080p)`, fix);
      }
    }
    if (handKeyed)
      add(
        'motion/hand-keyed',
        L,
        `${handKeyed} keyframe${handKeyed > 1 ? 's' : ''} without a motion preset`,
        'Use a preset from list_motion (motion: [{ use, at, by }]), or confirm.',
      );
    if ((settle.exit || 0) > (settle.enter ?? Infinity) + 1e-3)
      add('motion/exit-slower', L, `leaves in ${settle.exit!.toFixed(2)}s, arrived in ${settle.enter!.toFixed(2)}s`, 'Use a faster exit preset.');
  };
  for (const u of c.unknownMotion || [])
    add(
      'motion/unknown-preset',
      { layer: u.layer },
      `motion preset "${u.use}" is not defined`,
      'Use one from list_motion, or define it under motion.presets in TASTE.md.',
    );
  // the composition and each group: its own clock (times from its start), its background, its camera, its elements
  c.groups.forEach((s) => {
    const W: Where = s.id ? { layer: s.id } : {};
    const sibs = siblingGroups(c, s);
    const i = sibs.indexOf(s);
    // a group over the same frames as the one before it is a layer over it (a picture's levels), not the next shot
    const layered = i > 0 && sibs[i - 1].startFrame === s.startFrame && sibs[i - 1].endFrame === s.endFrame;
    // groups that follow one another (as scenes did) leave no gap between them
    const parent = s.parent === null ? undefined : groupOf(c, s.parent);
    if (parent && !parent.layers.length && !layered) {
      const cursor = i > 0 ? sibs[i - 1].endFrame : parent.startFrame;
      if (s.startFrame !== cursor)
        add(
          'timeline/gap',
          W,
          `group starts at frame ${s.startFrame}, the one before ended at frame ${cursor}`,
          `Set start to "${cursor - parent.startFrame}f".`,
        );
    }
    if (c.meta.bpm) {
      const beat = 60 / c.meta.bpm;
      for (const edge of [s.start, s.end]) {
        const off = Math.abs(edge / beat - Math.round(edge / beat)) * beat;
        if (off > 0.5 / c.meta.fps)
          add('timeline/beat', W, `edge ${edge}s is ${(off * 1000).toFixed(0)} ms off the beat`, `Snap to ${(Math.round(edge / beat) * beat).toFixed(3)}s.`);
      }
    }
    if (i > 0 && !layered && (!s.transition || s.transition.type === 'cut'))
      add('continuity/hard-cut', W, 'hard cut into this group', 'Add transition: { type: "fade", dur: 0.4 } or a push/zoom.');
    const len = s.end - s.start;
    // its groups are checked on their own: here they count as motion
    const busy: [number, number][] = s.children
      .filter((x) => x.group !== undefined)
      .map((x) => groupOf(c, x.group!)!)
      .map((g) => [g.start - s.start, g.end - s.start]);
    const layers = s.layers.map((l) => inGroupTime(l, s));
    // the product's own surfaces, not a near miss (L-7)
    const bgv = s.parent === null ? (s.background ?? c.meta.background) : s.background;
    walk(bgv, W, 'background');
    if (bgv !== undefined) {
      const ref = isRef(bgv) ? String(bgv).slice(1, -1) : null;
      // a project's own colour tokens are its product's colours; only the scheme's text and line roles are wrong here
      if (ref && c.tokens[ref] && ref.startsWith('md.sys.color.') && !SURFACE.test(ref))
        add(
          'token/surface',
          W,
          `background {${ref}} is not a fill colour of the scheme`,
          'Use {md.sys.color.surface}, a surface-container or a key colour token.',
        );
      else if (isColor(bgv)) {
        const [r, g, b] = rgb(bgv);
        let best: [string, number] | null = null;
        for (const k of Object.keys(c.tokens).filter((k) => SURFACE.test(k))) {
          const v = resolve(`{${k}}`, c.tokens, c.meta.theme);
          if (!isColor(v)) continue;
          const [r2, g2, b2] = rgb(v);
          const d = Math.hypot(r - r2, g - g2, b - b2);
          if (!best || d < best[1]) best = [k, d];
        }
        if (best)
          add(
            'token/surface',
            W,
            best[1] < 24 ? `background ${bgv} is a near miss of {${best[0]}}` : `background ${bgv} is not one of the product's surfaces`,
            `Use {${best[0]}}${best[1] < 24 ? '' : ', or the surface token the shot is meant to sit on'}.`,
          );
      }
    }
    // the transition out of this group: the shot's last entrance must have landed first (L-14)
    const next = sibs[i + 1];
    if (next?.transition && next.transition.type !== 'cut') {
      let land = -Infinity,
        who = '';
      for (const l of layers)
        for (const g of l.anim) {
          if (g.role !== 'enter') continue;
          const e = easeSpec(g, c.tokens);
          const end = g.at + (e ? e.settle : 0) + (g.prop.startsWith('char:') ? unitTail(l, c) : 0);
          if (end > land) [land, who] = [end, l.id];
        }
      if (land > len - 0.4 + 1e-3)
        add(
          'continuity/early-transition',
          { layer: who, t: +(s.start + Math.min(land, len)).toFixed(3) },
          `${who} lands at ${land.toFixed(2)}s, ${Math.max(0, len - land).toFixed(2)}s before the ${next.transition.type} out at ${len.toFixed(2)}s`,
          `Start ${who} earlier, or end the group at ${(land + 0.4).toFixed(2)}s or later.`,
        );
    }
    const ids = new Set(s.layers.map((l) => l.id));
    // the camera's moves are audited like a layer's (speed of the frame edge, settle, hand-keyed)
    [...layers, ...(s.camera ? [s.camera] : [])].forEach((l) => {
      const L: Where = { layer: l.id === CAMERA_ID && s.id ? s.id + '/' + CAMERA_ID : l.id };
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
        // a split text's per-unit move ends when its last unit lands
        const settle = e.settle + (seg.prop.startsWith('char:') ? unitTail(l, c) : 0);
        if (seg.at + settle > len + 1e-3)
          add(
            'motion/unsettled',
            { ...L, t: +(s.start + seg.at).toFixed(3) },
            `${seg.prop} settles at ${(seg.at + settle).toFixed(2)}s, ${s.id ? 'its group' : 'the composition'} is ${len.toFixed(2)}s`,
            `Start it by ${(len - settle).toFixed(2)}s or use a faster spring.`,
          );
        busy.push([seg.at, seg.at + settle]);
      });
      // idle layers, footage (a video layer plays) and code layers keep the group moving all the way through
      if (l.idle || l.type === 'video' || l.type === 'code') busy.push([0, len]);
      auditMotion(l, s.start, L);
      // a blur too faint to see (L-17)
      for (const g of l.anim.filter((g) => g.prop === 'blur' || g.prop === 'char:blur')) {
        const peak = Math.max(Number(resolve(g.from, c.tokens)) || 0, Number(resolve(g.to, c.tokens)) || 0) / (c.meta.height / 1080);
        if (peak > 0 && peak < 4)
          add(
            'motion/weak-blur',
            { ...L, t: +(s.start + g.at).toFixed(3) },
            `${g.preset || 'hand-keyed'}: ${g.prop} peaks at ${peak.toFixed(1)}px, which reads as no blur`,
            'Blur characters by about 10 px and whole shots by about 40 px, or drop the blur.',
          );
      }
      // a shape that morphs back and forth (L-5)
      {
        let r = Number(resolve(l.props?.radius, c.tokens)) || 0;
        let last: { at: number; sign: number } | undefined;
        for (const g of l.anim.filter((g) => g.prop === 'radius').sort((a, b) => a.at - b.at)) {
          const from = g.from === undefined ? r : Number(resolve(g.from, c.tokens)) || 0;
          const to = Number(resolve(g.to, c.tokens)) || 0;
          r = to;
          const sign = Math.sign(to - from);
          if (!sign) continue;
          if (last && last.sign !== sign && g.at - last.at < 1)
            add(
              'motion/shape-morph',
              { ...L, t: +(s.start + g.at).toFixed(3) },
              `radius turns back ${((g.at - last.at) * 1000).toFixed(0)} ms after it changed`,
              'Keep the shape; show the press with the press or squish preset.',
            );
          last = { at: g.at, sign };
        }
      }
      // the product's name, not a placeholder or someone else's (L-1)
      for (const bad of opts.product?.forbiddenNames || []) {
        const re = new RegExp(`(^|[^A-Za-z0-9])${bad.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}($|[^A-Za-z0-9])`, 'iu');
        // file paths (an avatar's src) are not read by the viewer
        const hit = strings([l.props, l.anim.map((g) => [g.from, g.to])]).find(
          (x) => !isRef(x) && !/^(\/|\.\/|data:)|\.(svg|png|jpe?g|webp|gif|mp4|webm)$/i.test(x) && re.test(x),
        );
        if (hit)
          add('copy/product-name', L, `"${hit.slice(0, 32)}" names ${bad}`, `Say ${opts.product?.name || "the project's product"} instead, in every language.`);
      }
      // typing at a person's pace (L-3)
      if (l.type === 'text') {
        const text = String(resolve(l.props.text, c.tokens) ?? '');
        const n = Array.from(text).length;
        if (l.typing) {
          const at = typeTimes(text, l.typing, c.meta.fps);
          const end = (at[n - 1] ?? l.typing.at) + 3 / c.meta.fps;
          busy.push([l.typing.at, end]);
          if (l.typing.cps < 10 || l.typing.cps > 25)
            add(
              'text/typing-speed',
              { ...L, t: +(s.start + l.typing.at).toFixed(3) },
              `types at ${l.typing.cps} characters a second`,
              'Use a cps between 10 and 25 (14 is a calm typist).',
            );
          if (end > len + 1e-3)
            add(
              'motion/unsettled',
              { ...L, t: +(s.start + l.typing.at).toFixed(3) },
              `typing ends at ${end.toFixed(2)}s, ${s.id ? 'its group' : 'the composition'} is ${len.toFixed(2)}s`,
              `Start it by ${(len - (end - l.typing.at)).toFixed(2)}s, raise cps, or make it longer.`,
            );
        }
        for (const g of l.anim.filter((g) => g.prop === 'typed')) {
          const e = easeSpec(g, c.tokens);
          const span = Math.abs(Number(g.to) - Number(g.from ?? 0)) * n;
          const d = e ? (e.kind === 'spring' ? e.settle : e.d) : 0;
          const cps = d > 0 ? span / d : Infinity;
          if (span >= 4 && (cps < 10 || cps > 25))
            add(
              'text/typing-speed',
              { ...L, t: +(s.start + g.at).toFixed(3) },
              `types ${Math.round(span)} characters in ${d.toFixed(2)}s (${cps === Infinity ? '∞' : cps.toFixed(0)} a second)`,
              `Use "typing": { "at": ${g.at.toFixed(2)}, "cps": 14 } instead of keying typed.`,
            );
        }
      }
      // a pointer presses a layer that presses (L-2); the hotspot is checked on the rendered frame
      if (l.clicks) {
        const t = layers.find((x) => x.id === l.clicks);
        if (!t) add('interaction/cursor-target', L, `clicks "${l.clicks}", which is not in its group`, 'Name an element of the same group.');
        else if (pressAt(t) === null)
          add(
            'interaction/cursor-target',
            L,
            `clicks "${l.clicks}", which never presses`,
            `Give ${l.clicks} a press (motion: [{ use: "press", at }]) when the pointer lands on it.`,
          );
      }
      if (l.on && !ids.has(l.on)) add('layout/badge', L, `is pinned on "${l.on}", which is not in its group`, 'Name an element of the same group.');
      // a headline entering as one block (L-11): the eye reads a line that arrives letter by letter, not one that slides
      const enters = l.anim.filter((g) => g.role === 'enter' && /^(opacity|y|scale)$/.test(g.prop));
      const text = l.type === 'text' ? String(resolve(l.props.text, c.tokens) ?? '') : '';
      if (
        enters.length &&
        !l.props.split &&
        !l.anim.some((g) => g.prop === 'letterSpacing') &&
        Number(resolve(l.props.fontSize, c.tokens)) >= 48 &&
        Array.from(text.replace(/\s+/g, '')).length >= 4
      )
        add(
          'motion/block-text',
          { ...L, t: +(s.start + Math.min(...enters.map((g) => g.at))).toFixed(3) },
          `"${text.slice(0, 24)}" enters as one block (${[...new Set(enters.map((g) => g.preset || 'hand-keyed'))].join(', ')})`,
          'Split it ("split": "char", or "word" for Latin) and use chars-in, chars-rise or chars-focus.',
        );
      // moving while the cut into the group is still happening (L-12): the eye has not landed yet
      const tin = i > 0 && s.transition && s.transition.type !== 'cut' ? s.transition.dur || 0 : 0;
      // overlapping the second half of a transition is fine; starting in its first half is not
      const early = l.anim.filter((g) => g.at < tin / 2 - 1e-3 && g.role !== 'hold' && g.role !== 'progress');
      if (early.length)
        add(
          'motion/early',
          { ...L, t: +(s.start + early[0].at).toFixed(3) },
          `${early[0].preset || early[0].prop} starts at ${early[0].at.toFixed(2)}s, in the first half of the ${s.transition!.type} into the group`,
          `Start it at ${(tin / 2).toFixed(2)}s or later, once the new shot is mostly in.`,
        );
      if (l.type === 'composition') {
        const name = String(l.props.composition ?? '');
        const child = c.nested?.[name];
        if (!child) add('composition/missing', L, `composition "${name}" does not exist`, 'Name one from list_compositions, or make it with new_composition.');
        else {
          const W = child.meta.width,
            H = child.meta.height,
            crop = cropOf(l.props, W, H),
            asked = l.props.crop as Record<string, unknown> | undefined;
          if (asked !== undefined && (!crop || (['x', 'y', 'w', 'h'] as const).some((k) => asked[k] !== undefined && Number(asked[k]) !== crop[k])))
            add(
              'composition/crop',
              L,
              `crop ${JSON.stringify(asked)} is not a region inside "${name}" (${W}×${H})${crop ? `: it shows ${crop.w}×${crop.h} at ${crop.x}, ${crop.y}` : ''}`,
              "Give crop { x, y, w, h } in the nested composition's own pixels, inside its frame.",
            );
          const shown = crop ? `${crop.w}×${crop.h} of it` : `${W}×${H}`;
          if (l.props.fit === 'fill' && Math.abs((crop ? crop.w / crop.h : W / H) / (Number(l.props.w) / Number(l.props.h)) - 1) > 0.01)
            add(
              'composition/stretched',
              L,
              `"${name}" (${shown}) is stretched into ${l.props.w}×${l.props.h}`,
              'Use fit "contain" or "cover", or give the layer a box of the same shape.',
            );
        }
      }
      if (l.type === 'code') {
        const at = s.layers.indexOf(l);
        const grade = s.layers.find((x, j) => x.type === 'adjustment' && j > at);
        if (grade)
          add(
            'adjustment/code-beneath',
            L,
            `drawn under the adjustment element "${grade.id}", where its page does not show`,
            `Move it after "${grade.id}" in the element list (it is then not graded), or render what it draws as a video or image.`,
          );
      }
      if (l.type === 'code') {
        const html = String(l.props.html ?? '');
        if (!html.trim() || !(Number(l.props.w) > 0) || !(Number(l.props.h) > 0))
          add(
            'code/empty',
            L,
            !html.trim() ? 'the code layer has no page' : 'the code layer has no box',
            'Give it props.html and a w × h box (add_code sets both).',
          );
        const url = /\b(?:src|href|from|import|url)\s*[=(]?\s*["'`](https?:\/\/[^"'`]+)/i.exec(html) ?? /\bimport\s*\(\s*["'`](https?:\/\/[^"'`]+)/i.exec(html);
        if (url) add('code/network', L, `loads ${url[1].slice(0, 80)} over the network`, 'Download it, import_file it, and load "/media/<file>" instead.');
        const seeks = /\b(?:window\.)?(?:seek|renderAt)\s*=/.test(html) || /function\s+(?:seek|renderAt)\b/.test(html);
        if (
          l.props.drive === 'clock' ||
          (!seeks && l.props.drive !== 'seek' && l.props.drive !== 'adapter' && /requestAnimationFrame|setInterval|setTimeout/.test(html))
        )
          add(
            'code/clock',
            L,
            'the page runs on its own clock: frames are stepped from its start',
            'Set window.seek = (t) => { … } to draw any time directly, if the page can.',
          );
      }
      if (l.type === 'component' && opts.components) {
        const tag = String(l.props.tag || '');
        const schema = opts.components[tag];
        if (!schema)
          add(
            'component/unknown',
            L,
            `<${tag}> is not one of the project's components`,
            FORMER_KIT.has(tag)
              ? `<${tag}> was one of the M3 Expressive elements MOGA shipped; it ships none now, and this project is older than that. Bring it back from MOGA Hub: hub_import @m3e/${tag.slice(4)} (or import_item from a project that has it).`
              : `Use one of ${Object.keys(opts.components).slice(0, 6).join(', ')}… (list_components).`,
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
        const shown = Math.min(len, l.end - s.start) - Math.max(0, inAt) + (sibs[i + 1]?.transition?.dur || 0) / 2;
        if (shown < need)
          add(
            'text/reading-time',
            L,
            `"${txt.slice(0, 24)}" is on screen ${shown.toFixed(1)}s, needs ~${need.toFixed(1)}s`,
            'Show it longer or shorten the copy.',
          );
      }
    });
    // overlapping action: entrances of different layers start apart
    const starts = layers
      .map((l) => ({ l, at: Math.min(...l.anim.filter((a) => a.role === 'enter').map((a) => a.at)) }))
      .filter((x) => Number.isFinite(x.at))
      .sort((a, b) => a.at - b.at);
    for (let k = 1; k < starts.length; k++)
      if (starts[k].at - starts[k - 1].at < lim.minStagger - 1e-6 && !(starts[k].l.allow?.together && starts[k - 1].l.allow?.together))
        add(
          'motion/stagger',
          { layer: starts[k].l.id, t: s.start + starts[k].at },
          `enters with ${starts[k - 1].l.id} at ${starts[k].at.toFixed(2)}s`,
          `Start it ${Math.max(lim.minStagger, 0.067).toFixed(2)}s or more after ${starts[k - 1].l.id}.`,
        );
    // dead holds: longest gap with no motion in the group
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
        { ...W, t: s.start + worst[0] },
        `static for ${(worst[1] - worst[0]).toFixed(1)}s (${worst[0].toFixed(1)}–${worst[1].toFixed(1)}s)`,
        'Add an idle drift ("idle": true) or a slow push, or shorten it.',
      );
  });
  for (const d of depthIssues(c)) add(d.rule, d.layer ? { layer: d.layer } : {}, d.message, d.fix);
  if (opts.flight !== false) for (const f of flightIssues(c)) add(f.rule, { layer: f.layer, t: f.t }, f.message, f.fix);
  return issues;
}
