// The preview transport starts at zero. Each version starts far enough to the right that
// the chosen moments all land on the latest one, even when that leaves a silent lead-in.
export type GridMode = 'time' | 'solo' | 'event' | 'progress';

export function gridSpan(lengths: number[], anchors: number[], mode: GridMode, active: number) {
  const anchor = mode === 'event' ? Math.max(0, ...anchors) : 0;
  const starts = lengths.map((_, i) => (mode === 'event' ? anchor - (anchors[i] ?? 0) : 0));
  const ends = lengths.map((length, i) => (Number.isFinite(length) ? starts[i]! + length : 0));
  const longest = Math.max(0, ...ends);
  const duration = mode === 'solo' ? ends[active] || longest : longest;
  return { anchor, starts, duration };
}

/** A negative time and a time at or beyond length hold the first and last pictures, silently. */
export function localTime(mode: GridMode, t: number, start: number, length: number, duration: number) {
  return mode === 'progress' && Number.isFinite(length) && duration > 0 ? (t / duration) * length : t - start;
}
