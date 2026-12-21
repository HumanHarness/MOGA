// Keyframe time domains: the single source of truth for how an attribute's keyframe `at` axis behaves
// across validation, frame snapping, clock shifting (head trims, splits, composition projection), and
// Studio editing. Mirrors `life_curve` in engine/format/src/format.rs.
//
// Two domains exist:
//   - `clock` (default, ~99% of keyable attributes): unbounded signed seconds on the element's own clock
//     (negative before `start` and past `duration` are valid, as in After Effects), snapped to whole frames,
//     and shifted whenever the element's start/head moves or when projected onto the composition clock.
//   - `life` (particle lifetime curves on `<Instances>`: `opacityOverLife`, `scaleOverLife`): normalised
//     `age / life` in `[0, 1]`, not clock seconds — keeps exact fractions (no frame snapping), rejects values
//     outside `[0, 1]` with `key/life_range`, and never shifts when the element moves or trims in time.
import type { Refusal } from './error-code.ts';

export type KeyDomainKind = 'clock' | 'life';

export type KeyDomain = {
  readonly kind: KeyDomainKind;
  /** Whether stops shift when the element's head is trimmed/split or projected onto the composition clock. */
  readonly shiftsWithClock: boolean;
  /** Inclusive `[min, max]` bounds for `at`, or `null` when unbounded (element clock time). */
  readonly range: readonly [number, number] | null;
};

const CLOCK_DOMAIN: KeyDomain = Object.freeze({ kind: 'clock', shiftsWithClock: true, range: null });
const LIFE_DOMAIN: KeyDomain = Object.freeze({ kind: 'life', shiftsWithClock: false, range: [0, 1] as const });

/** Attributes whose `at` axis is particle life `age / life` in `[0, 1]` rather than element clock seconds. */
const LIFE_CURVES: Readonly<Record<string, readonly string[]>> = {
  Instances: ['opacityOverLife', 'scaleOverLife'],
};

/** The keyframe `at` domain for `(tag, attr)`. Unknown/untagged attributes default to the unbounded element clock. */
export function keyDomain(tag: string | undefined, attr: string): KeyDomain {
  return tag && LIFE_CURVES[tag]?.includes(attr) ? LIFE_DOMAIN : CLOCK_DOMAIN;
}

/** Whether `(tag, attr)` is a bounded particle life curve (`[0, 1]`, does not shift with clock). */
export const isLifeCurve = (tag: string | undefined, attr: string): boolean => keyDomain(tag, attr).kind === 'life';

/** Composition-clock offset to apply when projecting `(tag, attr)`'s stops onto the composition timeline. */
export const keyClockOffset = (tag: string | undefined, attr: string, elementStart: number): number =>
  keyDomain(tag, attr).shiftsWithClock ? elementStart : 0;

/** Snaps `t` to a whole frame at `fps` (avoiding `-0`). */
const snapFrame = (t: number, fps: number): number => Math.round(t * fps) / fps + 0;

/** Validates and normalises a local `at` value for `(tag, attr)` at `fps`.
 *  - Clock domain: any finite signed number, snapped to whole frames.
 *  - Life domain: finite number within `[0, 1]`, fractional precision preserved. */
export function resolveKeyAt(tag: string | undefined, attr: string, raw: number, fps: number): { ok: true; at: number } | { ok: false; refusal: Refusal } {
  if (typeof raw !== 'number' || !Number.isFinite(raw)) return { ok: false, refusal: { code: 'key/invalid_time', args: {}, why: 'invalid keyframe time' } };
  const domain = keyDomain(tag, attr);
  if (domain.range) {
    const [lo, hi] = domain.range;
    if (raw < lo || raw > hi)
      return {
        ok: false,
        refusal: {
          code: 'key/life_range',
          args: { attr },
          why: `${attr} is a life curve: its keys stay between ${lo} and ${hi}`,
        },
      };
    return { ok: true, at: raw + 0 };
  }
  return { ok: true, at: snapFrame(raw, fps) };
}

/** Checks that every stop in `stops` satisfies `(tag, attr)`'s domain. Returns `null` when valid. */
export function checkKeyStops(tag: string | undefined, attr: string, stops: readonly { at: number }[]): Refusal | null {
  const domain = keyDomain(tag, attr);
  for (const s of stops) {
    if (typeof s.at !== 'number' || !Number.isFinite(s.at)) return { code: 'key/invalid_time', args: {}, why: 'invalid keyframe time' };
    if (domain.range) {
      const [lo, hi] = domain.range;
      if (s.at < lo || s.at > hi)
        return {
          code: 'key/life_range',
          args: { attr },
          why: `${attr} is a life curve: its keys stay between ${lo} and ${hi}`,
        };
    }
  }
  return null;
}

/** Shifts `stops` by `by` seconds when `(tag, attr)` lives on the element clock; returns a copy unchanged otherwise. */
export function shiftKeyStops<T extends { at: number }>(
  tag: string | undefined,
  attr: string,
  stops: readonly T[],
  by: number,
  round: (n: number) => number = (n) => +n.toFixed(6),
): T[] {
  if (!keyDomain(tag, attr).shiftsWithClock || by === 0) return stops.map((s) => ({ ...s }));
  return stops.map((s) => ({ ...s, at: round(s.at + by) + 0 }));
}
