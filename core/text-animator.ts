// A text's animator (docs/decisions/text-animators.md): how it splits into units, how far apart they start, and the
// unit values keyframed as one unit moves, every other unit playing the same keyframes `stagger` later. The engine
// draws it (engine/format TEXT spec: split, stagger, staggerFrom, staggerEase, unit*); this is the one catalogue the
// Studio's 逐字动画 group, its + menu and element_params read. Pure.
import { bezier } from './core.ts';
import { namedEase } from './eases.ts';

/** The unit values the group lists, by attribute. */
export type UnitAttr = 'unitY' | 'unitOpacity' | 'unitScale' | 'unitBlur' | 'unitRotateX' | 'unitWeight' | 'unitGlyph';

/** A unit value a person adds from +: where it enters from, and where it rests (the engine's value without it). */
export type UnitValue = {
  attr: UnitAttr;
  enter: number;
  rest: number;
  step: number;
  unit?: 'px' | '°';
};

/** The unit values, in the order the group lists them and + offers them. `unitGlyph` (a decode's scramble: it needs the
 * glyphs it draws from) and `unitWeight` (it rests at the text's own weight, which a variable face may not reach) are
 * listed when written but not offered. */
export const UNIT_VALUES: readonly UnitValue[] = [
  { attr: 'unitY', enter: 40, rest: 0, step: 1, unit: 'px' },
  { attr: 'unitOpacity', enter: 0, rest: 1, step: 0.01 },
  { attr: 'unitScale', enter: 0.6, rest: 1, step: 0.01 },
  { attr: 'unitBlur', enter: 12, rest: 0, step: 0.5, unit: 'px' },
  { attr: 'unitRotateX', enter: -90, rest: 0, step: 1, unit: '°' },
];

/** Written unit values the group lists but + does not offer. */
const LISTED_ONLY: readonly string[] = ['unitWeight', 'unitGlyph'] satisfies UnitAttr[];

/** The animator's settings, shown on the group's header rather than as rows: never keyframed. */
export const ANIMATOR_SETTINGS = ['split', 'stagger', 'staggerFrom', 'staggerSeed', 'staggerEase', 'unitMask', 'unitOriginY', 'glyphs'] as const;

/** Which unit goes first (the engine's ORDERS): the first, the last, the middle out, the ends in, or a shuffle. */
export const STAGGER_FROM = ['start', 'end', 'center', 'edges', 'random'] as const;
export type StaggerFrom = (typeof STAGGER_FROM)[number];
/** How the delays spread over the units, as the header offers it: evenly, the early units bunched (in), the late ones
 * bunched (out), or both ends (inOut). The engine takes any curve from 0 to 1. */
export const STAGGER_EASES = ['linear', 'in', 'out', 'inOut'] as const;

/** How a text splits, as the header's choice offers it. `lines` is timed line by line. */
export const SPLITS = ['chars', 'words', 'auto', 'lines'] as const;
export type Split = (typeof SPLITS)[number];

/** The stagger a text gets when its first unit value is added (s). */
export const FIRST_STAGGER = 0.04;
/** How long an added unit value takes to enter (s), and its ease. */
export const ENTER_DUR = 0.4;
export const ENTER_EASE = 'out(3)';

/** Whether `attr` is a unit value (a row of the group). */
export const isUnitValue = (attr: string): attr is UnitAttr => UNIT_VALUES.some((u) => u.attr === attr) || LISTED_ONLY.includes(attr);
/** Whether `attr` belongs to the animator: a unit value or a setting. */
export const isAnimatorAttr = (attr: string) => isUnitValue(attr) || (ANIMATOR_SETTINGS as readonly string[]).includes(attr);

/** The group's order of a unit value (a written one + does not offer goes last). */
export const unitOrder = (attr: string) => {
  const i = UNIT_VALUES.findIndex((u) => u.attr === attr);
  return i < 0 ? UNIT_VALUES.length + LISTED_ONLY.indexOf(attr) : i;
};

const cjk = (c: string) => /[⺀-鿿가-힯豈-﫿＀-￯]/u.test(c);

/** How many units a text splits into, as the engine counts them (format.rs units): characters but spaces, words, or by
 * script (a CJK character or a word). Null for lines, which only the laid-out text knows. */
export function unitCount(text: string, split: string): number | null {
  if (split === 'lines') return null;
  if (split === 'words') return text.split(/\s+/u).filter(Boolean).length;
  if (split === 'auto') {
    let n = 0;
    let inWord = false;
    for (const c of text) {
      if (cjk(c)) {
        n++;
        inWord = false;
      } else if (/\s/u.test(c)) inWord = false;
      else if (!inWord) {
        n++;
        inWord = true;
      }
    }
    return n;
  }
  return [...text].filter((c) => !/\s/u.test(c)).length;
}

/** The engine's mix64 (format.rs): a 64-bit integer to a number in 0–1, so a shuffle here is the engine's shuffle. */
function mix64(z: bigint): number {
  const M = (1n << 64n) - 1n;
  z = (z + 0x9e3779b97f4a7c15n) & M;
  z = ((z ^ (z >> 30n)) * 0xbf58476d1ce4e5b9n) & M;
  z = ((z ^ (z >> 27n)) * 0x94d049bb133111ebn) & M;
  z ^= z >> 31n;
  return Number(z >> 11n) / 2 ** 53;
}

/** A curve written as staggerEase, from 0 to 1: the engine's in, out and inOut are cubic. Null for one only the engine
 * reads (an easing token), which these delays take as linear. */
function spreadOf(ease: string | null | undefined): ((u: number) => number) | null {
  if (!ease || ease === 'linear') return null;
  const named = { in: 'inCubic', out: 'outCubic', inOut: 'inOutCubic' }[ease] ?? ease;
  const b = /^cubic-bezier\(([^)]*)\)$/.exec(ease.trim());
  if (b) {
    const p = b[1]!.split(',').map(Number);
    return p.length === 4 && p.every(Number.isFinite) ? (u) => bezier(u, p as [number, number, number, number]) : null;
  }
  return namedEase(named);
}

/** How many steps a text's units take from the first to start to the last (the middle out or the ends in take half). */
export const staggerSteps = (units: number, from?: string | null) => {
  const last = Math.max(0, Math.floor(units) - 1);
  return from === 'center' || from === 'edges' ? Math.floor(last / 2) : last;
};

/** When each of `units` units starts after the first (s), as the engine times them (format.rs unit_delays): `stagger` a
 * step, the steps counted from where `from` starts, spread over the steps by `ease`. */
export function unitDelays(units: number, stagger: number, from?: string | null, seed = 0, ease?: string | null): number[] {
  const n = Math.max(1, Math.floor(units));
  const last = n - 1;
  const steps = staggerSteps(n, from);
  const out = (i: number) => Math.floor(Math.abs(2 * i - last) / 2);
  let rank = (i: number) => i;
  if (from === 'end') rank = (i) => last - i;
  else if (from === 'center') rank = out;
  else if (from === 'edges') rank = (i) => steps - out(i);
  else if (from === 'random') {
    const s = (BigInt.asUintN(64, BigInt(Math.round(seed))) * 0x10000001n) & ((1n << 64n) - 1n);
    const key = (i: number) => mix64(s ^ (BigInt(i) << 3n));
    const order = Array.from({ length: n }, (_, i) => i).sort((a, b) => key(a) - key(b) || a - b);
    const ranks: number[] = [];
    order.forEach((i, r) => (ranks[i] = r));
    rank = (i) => ranks[i]!;
  }
  const spread = spreadOf(ease);
  // evenly: whole steps, as the engine times them
  return Array.from({ length: n }, (_, i) => (steps === 0 ? 0 : spread ? stagger * steps * spread(rank(i) / steps) : stagger * rank(i)));
}

/** The stretch the animator plays over, on the element's clock: from its earliest unit keyframe to its latest one plus
 * the latest unit's delay, when the last unit lands, and where each unit starts. Null without keyframes. */
export function cascade(times: readonly number[], delays: readonly number[]): { from: number; to: number; starts: number[] } | null {
  if (!times.length) return null;
  const first = Math.min(...times);
  const last = Math.max(...times);
  const starts = (delays.length ? delays : [0]).map((d) => first + d);
  const latest = Math.max(0, ...delays);
  return {
    from: Math.min(first, ...starts),
    to: Math.max(last, last + latest),
    starts,
  };
}

/** The stagger that makes the last unit land at `to` (s from the element's start), as the cascade bar's end dragged
 * there sets it; never below 0, on whole thousandths. */
export function staggerTo(times: readonly number[], units: number, to: number, from?: string | null): number {
  const steps = staggerSteps(units, from);
  if (!times.length || steps < 1) return 0;
  const last = Math.max(...times);
  return Math.max(0, Math.round(((to - last) / steps) * 1000) / 1000);
}

const num = (v: number) => String(Math.round(v * 1000) / 1000);

/** The TSX source of unit value `attr` entering at `at` (s from the element's start): from its entering value to where
 * it rests, over ENTER_DUR, out(3). */
export function entranceSource(attr: string, at: number): string {
  const u = UNIT_VALUES.find((x) => x.attr === attr);
  if (!u) throw new Error(`${attr} is not a unit value`);
  const t = Math.max(0, at);
  return `{[{ at: ${num(t)}, value: ${num(u.enter)} }, { at: ${num(t + ENTER_DUR)}, value: ${num(u.rest)}, ease: '${ENTER_EASE}' }]}`;
}

/** The attributes set_tsx_attrs writes to add unit value `attr` to a text at `at`: its entrance, and a split and a
 * stagger when the text has none. */
export function addUnitValue(written: ReadonlySet<string>, attr: string, at: number): { attr: string; value: string }[] {
  return [
    ...(written.has('split') ? [] : [{ attr: 'split', value: '"auto"' }]),
    ...(written.has('stagger') ? [] : [{ attr: 'stagger', value: `{${FIRST_STAGGER}}` }]),
    { attr, value: entranceSource(attr, at) },
  ];
}

/** The attributes set_tsx_attrs takes away to remove a text's animator: every one of it written. */
export const removeAnimator = (written: Iterable<string>) => [...written].filter(isAnimatorAttr).map((attr) => ({ attr, value: null }));

/** What the preview says over each unit at composition time `t` (docs/decisions/text-animators.md §5): its place in
 * the order the units start (1 the first; units starting together share it), and whether it is moving, between its
 * own first and last unit keyframe (`times` on the text's clock from `start`, each unit `delays` later). */
export function unitMarks(delays: readonly number[], times: readonly number[], start: number, t: number): { order: number; moving: boolean }[] {
  const starts = [...new Set(delays)].sort((a, b) => a - b);
  const [lo, hi] = times.length ? [Math.min(...times), Math.max(...times)] : [0, 0];
  return delays.map((d) => {
    const local = t - start - d;
    return { order: starts.indexOf(d) + 1, moving: hi > lo && local >= lo && local <= hi };
  });
}

/** A named animator (docs/decisions/text-animators.md §6): the kinetic-type pack's moves written as a text's own
 * settings and unit keyframes, so they can be changed afterwards like any keyframes. Each key is [seconds after the
 * playhead, value, ease]. */
export type Preset = {
  id: 'rise' | 'pop' | 'blurIn' | 'flip' | 'type' | 'decode';
  split: Split;
  stagger: number;
  from?: StaggerFrom;
  mask?: boolean;
  originY?: number;
  glyphs?: string;
  keys: { attr: UnitAttr; keys: [number, number, string?][] }[];
};

/** The glyphs a decode scrambles through: `unitGlyph` k shows the k-th. */
const DECODE_GLYPHS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';

/** The presets + offers, in its order. Timings follow the kinetic-type pack (engine/library/kinetic-type): each unit's
 * landing time and stagger by effect. */
export const PRESETS: readonly Preset[] = [
  // each unit lifts out of its own line's mask
  {
    id: 'rise',
    split: 'auto',
    stagger: 0.05,
    mask: true,
    keys: [
      {
        attr: 'unitY',
        keys: [
          [0, 60],
          [0.8, 0, 'out(4)'],
        ],
      },
    ],
  },
  // each springs up from nothing
  {
    id: 'pop',
    split: 'auto',
    stagger: 0.08,
    keys: [
      {
        attr: 'unitOpacity',
        keys: [
          [0, 0],
          [0.15, 1],
        ],
      },
      {
        attr: 'unitScale',
        keys: [
          [0, 0],
          [0.55, 1, 'outBack(1.6)'],
        ],
      },
    ],
  },
  // focuses from the middle out
  {
    id: 'blurIn',
    split: 'auto',
    stagger: 0.05,
    from: 'center',
    keys: [
      {
        attr: 'unitOpacity',
        keys: [
          [0, 0],
          [0.5, 1],
        ],
      },
      {
        attr: 'unitBlur',
        keys: [
          [0, 16],
          [0.9, 0, 'out(3)'],
        ],
      },
    ],
  },
  // each turns up on its baseline
  {
    id: 'flip',
    split: 'auto',
    stagger: 0.06,
    originY: 0.85,
    keys: [
      {
        attr: 'unitOpacity',
        keys: [
          [0, 0],
          [0.2, 1],
        ],
      },
      {
        attr: 'unitRotateX',
        keys: [
          [0, -90],
          [0.6, 0, 'out(3)'],
        ],
      },
    ],
  },
  // character by character, as typed
  {
    id: 'type',
    split: 'chars',
    stagger: 0.06,
    keys: [
      {
        attr: 'unitOpacity',
        keys: [
          [0, 0],
          [0.02, 1],
        ],
      },
    ],
  },
  // each character scrambles through the glyphs, then locks
  {
    id: 'decode',
    split: 'chars',
    stagger: 0.04,
    glyphs: DECODE_GLYPHS,
    keys: [
      {
        attr: 'unitOpacity',
        keys: [
          [0, 0],
          [0.02, 1],
        ],
      },
      {
        attr: 'unitGlyph',
        keys: [
          [0, 0],
          [0.5, DECODE_GLYPHS.length - 1],
          [0.52, -1],
        ],
      },
    ],
  },
];

/** A preset's keyframes as a TSX attribute's source, `at` seconds into the text. */
const keysSource = (keys: [number, number, string?][], at: number) =>
  `{[${keys.map(([dt, v, ease]) => `{ at: ${num(at + dt)}, value: ${num(v)}${ease ? `, ease: '${ease}'` : ''} }`).join(', ')}]}`;

/** The attributes set_tsx_attrs writes to give a text preset `id` at `at` (seconds into the text): the text's animator
 * as `written` is taken away first, but for what the preset writes again. */
export function presetSets(written: ReadonlySet<string>, id: Preset['id'], at: number): { attr: string; value: string | null }[] {
  const p = PRESETS.find((x) => x.id === id);
  if (!p) throw new Error(`${id} is not a preset`);
  const t = Math.max(0, at);
  const sets: { attr: string; value: string }[] = [
    { attr: 'split', value: JSON.stringify(p.split) },
    { attr: 'stagger', value: `{${num(p.stagger)}}` },
    ...(p.from ? [{ attr: 'staggerFrom', value: JSON.stringify(p.from) }] : []),
    ...(p.mask ? [{ attr: 'unitMask', value: '{true}' }] : []),
    ...(p.originY !== undefined ? [{ attr: 'unitOriginY', value: `{${num(p.originY)}}` }] : []),
    ...(p.glyphs ? [{ attr: 'glyphs', value: JSON.stringify(p.glyphs) }] : []),
    ...p.keys.map((k) => ({ attr: k.attr, value: keysSource(k.keys, t) })),
  ];
  return [...removeAnimator(written).filter((r) => !sets.some((s) => s.attr === r.attr)), ...sets];
}
