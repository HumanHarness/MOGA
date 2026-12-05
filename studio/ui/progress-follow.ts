// How a progress indicator's shown value follows the value it is given. Work reports how far it is in steps (a few a
// second, sometimes one big one), and drawing each step as it comes makes the line jump. The shown value instead moves
// toward the latest one on a critically damped spring, so it glides, never overshoots and never goes back: a value
// that falls a little (a total re-estimated) is waited out, and only a fall to 0 or by more than RESET starts over.
// A held one (`hold`: the Control Rail's ring, how far everything coming in has got) never goes back at all while it
// is shown: more work joining the batch makes it wait until the whole catches up. Close enough, it lands exactly on the
// value, so the frame loop that drives it can stop until the value changes (ui/progress.tsx).

/** Where the shown value is and how fast it moves (per second). */
export type Follow = { x: number; v: number };

/** The spring's stiffness: md.sys.motion.spring.expressive.spatial.slow's, critically damped so it cannot overshoot. */
const STIFFNESS = 200;
const OMEGA = Math.sqrt(STIFFNESS);
/** A fall bigger than this is a new run, shown at once. */
export const RESET = 0.2;
/** Closer than this, the shown value is there: it lands on the value and stops moving. Under a tenth of a pixel on a
 * full-width line. */
export const ARRIVED = 0.0005;
/** A frame longer than this (a hidden tab) is taken as this long. */
const MAX_STEP = 100;

/** Where `s` is `ms` later, moving toward `target` (0..1). Exact for any step, so frame timing does not change the path.
 * Held, it never goes back. */
export function follow(s: Follow, target: number, ms: number, hold = false): Follow {
  const to = Math.max(0, Math.min(1, target));
  if (to < s.x) return !hold && (to === 0 || s.x - to > RESET) ? { x: to, v: 0 } : { x: s.x, v: 0 };
  if (to - s.x < ARRIVED) return { x: to, v: 0 };
  const t = Math.min(MAX_STEP, Math.max(0, ms)) / 1000;
  const d = s.x - to;
  const e = Math.exp(-OMEGA * t);
  const c = s.v + OMEGA * d;
  // the critically damped solution: x(t) = to + (d + c t) e^(-ωt)
  const x = to + (d + c * t) * e;
  const v = (s.v - OMEGA * c * t) * e;
  // round-off must not carry it past the target or backwards
  const next = { x: Math.min(to, Math.max(s.x, x)), v: Math.max(0, v) };
  return to - next.x < ARRIVED ? { x: to, v: 0 } : next;
}
/** Whether a shown value still moves toward `target`: false once it is there (or held above it). */
export const moving = (s: Follow, target: number) => s.x < Math.max(0, Math.min(1, target));
