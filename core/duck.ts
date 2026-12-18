// Music made quieter while someone speaks (duck_music, docs/decisions/media.md#ducking): where the voice is heard, as a
// transcript's segments or the stretches its level stands above its noise floor, and the gain that follows it, lowered
// `by` dB from `attack` seconds before speech starts and back up over `release` seconds once it has been quiet for
// `hold`. Stretches closer than a full fall and rise stay down between them, so the music does not pump in short
// pauses. The gain multiplies the music's own volume curve, key by key, so what the music did before (a fade, a swell)
// is kept under the dip. Pure.
import { valueAt, type Stop } from './tsx-values.ts';

export type Span = { from: number; to: number };
export type DuckShape = { by: number; attack: number; release: number; hold: number };

/** The stretches the level stands above `level` dB (levels a `window` seconds each), with pauses shorter than `gap`
 * seconds joined and stretches shorter than `min` left out, as a click or a breath is. */
export function loudSpans(levels: Float32Array, window: number, level: number, gap = 0.3, min = 0.1): Span[] {
  const out: Span[] = [];
  let start = -1;
  for (let k = 0; k <= levels.length; k++) {
    const loud = k < levels.length && levels[k]! >= level;
    if (loud && start < 0) start = k;
    if (loud || start < 0) continue;
    const span = { from: start * window, to: k * window };
    start = -1;
    const last = out.at(-1);
    if (last && span.from - last.to < gap) last.to = span.to;
    else out.push(span);
  }
  return out.filter((s) => s.to - s.from >= min).map((s) => ({ from: +s.from.toFixed(3), to: +s.to.toFixed(3) }));
}

/** The ducking gain (linear, 1 where the music is left alone) as [seconds, gain] points joined by straight lines. */
export function duckGain(spans: Span[], o: DuckShape): [number, number][] {
  const sorted = [...spans].filter((s) => s.to > s.from).sort((a, b) => a.from - b.from);
  const merged: Span[] = [];
  for (const s of sorted) {
    const last = merged.at(-1);
    // the music would not be back up before it has to go down again
    if (last && s.from - o.attack <= last.to + o.hold + o.release) last.to = Math.max(last.to, s.to);
    else merged.push({ ...s });
  }
  const g = 10 ** (-Math.abs(o.by) / 20);
  return merged.flatMap((s): [number, number][] => [
    [s.from - o.attack, 1],
    [s.from, g],
    [s.to + o.hold, g],
    [s.to + o.hold + o.release, 1],
  ]);
}

/** The gain at t along `points` (1 before the first and after the last). */
export function gainAt(points: [number, number][], t: number): number {
  if (!points.length || t <= points[0]![0] || t >= points.at(-1)![0]) return 1;
  for (let k = 1; k < points.length; k++) {
    const [b, vb] = points[k]!;
    const [a, va] = points[k - 1]!;
    if (t <= b) return b > a ? va + ((vb - va) * (t - a)) / (b - a) : vb;
  }
  return 1;
}

/** Keys that leave no straight segment broken: a key on the line between its neighbours is dropped. */
function thin(keys: { at: number; value: number }[]): { at: number; value: number }[] {
  const out: { at: number; value: number }[] = [];
  for (const k of keys) {
    while (out.length >= 2) {
      const [a, b] = [out.at(-2)!, out.at(-1)!];
      const on = a.value + ((k.value - a.value) * (b.at - a.at)) / Math.max(1e-9, k.at - a.at);
      if (Math.abs(on - b.value) > 1e-4) break;
      out.pop();
    }
    out.push(k);
  }
  return out;
}

/** A volume (a still level or straight keys, on its own clock) times the ducking gain, over [from, to] of that clock;
 * `film` is the film second at that clock's 0, as the gain is in film seconds. Answers the volume's keys, or the base as
 * it was when no dip reaches the stretch. */
export function duckedVolume(base: number | Stop[], gain: [number, number][], film: number, from: number, to: number): number | Stop[] {
  const at = (t: number) => (typeof base === 'number' ? base : valueAt(base, t));
  const times = new Set<number>([from, to]);
  if (typeof base !== 'number') for (const k of base) times.add(k.at);
  let touched = false;
  for (const [t] of gain) {
    const local = t - film;
    if (local > from && local < to) {
      times.add(local);
      touched = true;
    }
  }
  // a dip that spans the whole stretch has no point inside it
  if (!touched && gainAt(gain, from + film) === 1 && gainAt(gain, to + film) === 1) return base;
  const keys = [...times].sort((a, b) => a - b).map((t) => ({ at: +t.toFixed(4), value: +(at(t) * gainAt(gain, t + film)).toFixed(4) }));
  return thin(keys);
}
