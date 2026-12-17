// Where a sound is quiet (issue 1865): its level, window by window, and the stretches below a threshold for at least a
// minimum length, so an agent can hand them to `cut` (core/tsx-cut.ts). The level is the root mean square of each window
// in dB below full scale. The waveform peaks a file's info keeps (ops/media-info.ts, PEAKS pairs across the whole file)
// are too coarse for this: on a ten-minute file one pair spans some 2.3 s, longer than most pauses, and a peak says how
// loud the loudest sample was, not how loud the stretch sounds. So the sound is read again at a low rate
// (ops/registry/tsx-cut.ts). Pure.

/** The level of each `window` samples of 16-bit mono sound, in dB below full scale (-120 for silence). */
export function levelsOf(pcm: Int16Array, window: number): Float32Array {
  const n = Math.ceil(pcm.length / window);
  const out = new Float32Array(n);
  for (let k = 0; k < n; k++) {
    const [a, b] = [k * window, Math.min(pcm.length, (k + 1) * window)];
    let sum = 0;
    for (let j = a; j < b; j++) sum += pcm[j]! * pcm[j]!;
    const rms = Math.sqrt(sum / Math.max(1, b - a)) / 32768;
    out[k] = rms > 1e-6 ? 20 * Math.log10(rms) : -120;
  }
  return out;
}

export type QuietOptions = {
  /** seconds a level stands for */
  window: number;
  /** below this (dB) is quiet */
  level: number;
  /** the shortest quiet stretch kept, in seconds */
  min: number;
  /** seconds of quiet left on each side of a stretch, so speech is not cut off at its edges */
  pad: number;
};

/** The quiet stretches, in seconds from the first level, each at least `min` long before it is padded. A stretch at the
 * very start or end keeps no pad on that side: there is no speech there to keep. */
export function quietRanges(levels: Float32Array, o: QuietOptions): { from: number; to: number }[] {
  const out: { from: number; to: number }[] = [];
  const end = levels.length * o.window;
  let start = -1;
  for (let k = 0; k <= levels.length; k++) {
    const quiet = k < levels.length && levels[k]! < o.level;
    if (quiet && start < 0) start = k;
    if (quiet || start < 0) continue;
    const [a, b] = [start * o.window, k * o.window];
    start = -1;
    if (b - a < o.min) continue;
    const from = a === 0 ? 0 : a + o.pad;
    const to = b >= end ? end : b - o.pad;
    if (to > from) out.push({ from: +from.toFixed(3), to: +to.toFixed(3) });
  }
  return out;
}

/** The level a pause is below when none is given: half way between the noise floor and speech, in dB. Recordings
 * differ by tens of dB in both (a quiet studio, a room with a fan, a phone held far away), so a fixed level fits one and
 * misses another. A clip with few pauses has its noise floor among its quieter syllables; those dip below half way
 * only for moments, which `min` leaves out. */
export function quietLevel(noise: number, speech: number): number {
  return +((noise + speech) / 2).toFixed(1);
}

/** The level that `share` of the windows are at or below (0.1: the noise floor; 0.9: speech), in dB. */
export function levelAt(levels: Float32Array, share: number): number {
  if (!levels.length) return -120;
  const sorted = Float32Array.from(levels).sort();
  return +sorted[Math.min(sorted.length - 1, Math.floor(share * sorted.length))]!.toFixed(1);
}
