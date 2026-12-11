// The curves the curve area's 曲线预设 offers, in groups: M3's standard speed curves, ease in and out, curves that swing
// past and come back, Anime.js's named curves (core/eases.ts), and M3's springs as the motion tokens name them. Each is an
// ease as a keyframe takes it (set_param ease), so applying one writes exactly this; the project's own ease tokens come
// after them (curve-area.tsx), and a spring by feel is made with two sliders.
import type { PersonalCurvePreset } from '../../core/curve-preset-rpc.ts';

/** A speed curve's four numbers (curve-maths.ts Bez). */
type Bez = [number, number, number, number];

/** One preset: the key of its name in the Studio's words (none: it is called by its ease, an Anime.js name), and its
 * ease. */
export type CurvePreset = {
  key?: string;
  name?: string;
  ease: PersonalCurvePreset['ease'];
  /** One of the person's own (ops/curve-presets.ts): its id. */
  id?: string;
};
export type CurveGroup = { key: string; items: CurvePreset[] };

const SPRINGS = ['standard', 'expressive'].flatMap((style) =>
  ['fast', 'default', 'slow'].map((speed) => ({
    key: `curve.p_${style}_${speed}`,
    ease: `{md.sys.motion.spring.${style}.spatial.${speed}}`,
  })),
);

export const CURVE_GROUPS: CurveGroup[] = [
  {
    key: 'curve.group_m3',
    items: [
      { key: 'curve.p_standard', ease: [0.2, 0, 0, 1] },
      { key: 'curve.p_emph_decel', ease: [0.05, 0.7, 0.1, 1] },
      { key: 'curve.p_emph_accel', ease: [0.3, 0, 0.8, 0.15] },
      { key: 'curve.p_std_decel', ease: [0, 0, 0, 1] },
      { key: 'curve.p_std_accel', ease: [0.3, 0, 1, 1] },
      { key: 'curve.p_linear', ease: 'linear' },
    ],
  },
  {
    key: 'curve.group_ease',
    items: [
      { name: 'ease', ease: [0.25, 0.1, 0.25, 1] },
      { key: 'curve.p_in', ease: [0.42, 0, 1, 1] },
      { key: 'curve.p_out', ease: [0, 0, 0.58, 1] },
      { key: 'curve.p_in_out', ease: [0.42, 0, 0.58, 1] },
    ],
  },
  {
    key: 'curve.group_back',
    items: [
      { key: 'curve.p_back_out', ease: [0.34, 1.56, 0.64, 1] },
      { key: 'curve.p_back_in', ease: [0.36, 0, 0.66, -0.56] },
      { key: 'curve.p_back_in_out', ease: [0.68, -0.6, 0.32, 1.6] },
    ],
  },
  {
    key: 'curve.group_anime',
    items: [
      'out(3)',
      'outQuad',
      'outCubic',
      'outQuart',
      'outExpo',
      'outCirc',
      'inOutSine',
      'inOutQuint',
      'outBack(1.7)',
      'outElastic(1, .4)',
      'outBounce',
      'steps(6)',
    ].map((n) => ({ name: n, ease: n })),
  },
  { key: 'curve.group_spring', items: SPRINGS },
];

/** Two eases that are the same curve (numbers to 3 places). */
export const sameEase = (a: unknown, b: unknown) => keyOf(a) === keyOf(b);
const keyOf = (e: unknown): string => {
  const b = Array.isArray(e) ? e : e && typeof e === 'object' && 'bezier' in e ? (e as { bezier: unknown }).bezier : null;
  if (Array.isArray(b)) return JSON.stringify(b.map((n: number) => +n.toFixed(3)));
  if (e && typeof e === 'object' && 'bounce' in e) {
    const s = e as { bounce: number; dur: number };
    return JSON.stringify({
      bounce: +(+s.bounce).toFixed(2),
      dur: +(+s.dur).toFixed(3),
    });
  }
  return JSON.stringify(e ?? null);
};

/** A spring made with the sliders, until the person moves them. */
export const DRAFT_SPRING = { bounce: 0.3, dur: 0.6 };

/** An ease as the value of a project token that names the same curve (put_token): a speed curve as cubicBezier, a
 * spring by feel or a spring token's own numbers as spring, a named curve as curve (both spanning the keyframe's time
 * where they are used), linear as the straight speed curve. Another ease token is kept as itself (null). */
export function asToken(
  ease: unknown,
  tokens: Record<string, { type?: string; value: any }>,
): { type: 'cubicBezier' | 'curve' | 'spring'; value: unknown } | null {
  if (Array.isArray(ease)) return { type: 'cubicBezier', value: ease };
  if (ease === 'linear') return { type: 'cubicBezier', value: [0, 0, 1, 1] };
  if (ease && typeof ease === 'object' && 'bezier' in ease) return { type: 'cubicBezier', value: (ease as { bezier: unknown }).bezier };
  if (ease && typeof ease === 'object' && 'bounce' in ease) {
    const s = ease as { bounce: number; dur: number };
    return { type: 'spring', value: { bounce: s.bounce, dur: s.dur } };
  }
  if (typeof ease === 'string' && /^\{[^}]+\}$/.test(ease)) {
    const t = tokens[ease.slice(1, -1)];
    if (t?.type === 'spring' && t.value && Number.isFinite(t.value.stiffness))
      return {
        type: 'spring',
        value: { stiffness: t.value.stiffness, dampingRatio: t.value.damping },
      };
    return null;
  }
  if (typeof ease === 'string') return { type: 'curve', value: { curve: ease } };
  if (ease && typeof ease === 'object' && 'curve' in ease)
    return {
      type: 'curve',
      value: { curve: (ease as { curve: string }).curve },
    };
  return null;
}

/** The id of a project ease token named `name` (ease.<words of it>, or ease.curve-<n> for a name in other letters),
 * not one of `taken`. */
export function easeRef(name: string, taken: ReadonlySet<string>): string {
  const words = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  const base = words ? `ease.${words}` : 'ease.curve';
  let ref = words ? `{${base}}` : `{${base}-1}`;
  for (let n = 2; taken.has(ref); n++) ref = `{${base}-${n}}`;
  return ref;
}

/** An ease as one of the person's own presets keeps it (save_curve_preset): the same curve without a token, which only
 * means something in its project; null for one that cannot be (a token of a kind a keyframe does not take). */
export function asOwn(ease: unknown, tokens: Record<string, { type?: string; value: any }>): CurvePreset['ease'] | null {
  if (typeof ease === 'string' && /^\{[^}]+\}$/.test(ease)) {
    const t = tokens[ease.slice(1, -1)];
    const v = t?.value;
    if (t?.type === 'spring' && v && Number.isFinite(v.stiffness)) return { stiffness: v.stiffness, damping: v.damping };
    if (t?.type === 'spring' && v && Number.isFinite(v.bounce)) return { bounce: v.bounce, dur: v.dur };
    if (t?.type === 'cubicBezier' && Array.isArray(v)) return v as Bez;
    if (t?.type === 'curve' && v && typeof v.curve === 'string') return v.curve;
    return null;
  }
  if (ease && typeof ease === 'object' && 'bezier' in ease) return (ease as { bezier: Bez }).bezier;
  if (ease && typeof ease === 'object' && 'curve' in ease) return (ease as { curve: string }).curve;
  return (ease ?? null) as CurvePreset['ease'] | null;
}
