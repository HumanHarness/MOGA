// What a clip's waveform (timeline-wave.tsx) works out before it draws: the gain its volume puts on it at a moment, and
// the level of its file's peaks to draw from at a zoom; and what a track's meter (timeline-track-meter.tsx) shows. Pure.
import type { RowClip } from '../../core/timeline-edit-rpc.ts';

/** The gain at `t` seconds into the clip: its volume, straight between its keys. */
export function gainAt(volume: NonNullable<RowClip['wave']>['volume'], t: number): number {
  if (volume === undefined) return 1;
  if (typeof volume === 'number') return volume;
  if (!volume.length) return 1;
  if (t <= volume[0]!.at) return volume[0]!.value;
  for (let k = 1; k < volume.length; k++) {
    const [a, b] = [volume[k - 1]!, volume[k]!];
    if (t <= b.at) return b.at > a.at ? a.value + ((b.value - a.value) * (t - a.at)) / (b.at - a.at) : b.value;
  }
  return volume[volume.length - 1]!.value;
}

/** The level whose bins are just finer than `seconds` (of the file) a point: its index, 0 the finest. */
export function levelFor(s: { bin: number; factor: number; levels: readonly number[] }, seconds: number): number {
  let level = 0;
  while (level + 1 < s.levels.length && s.bin * s.factor ** (level + 1) <= seconds) level++;
  return level;
}

/** The track meter's floor (dBFS): anything quieter reads empty. */
const FLOOR = -60;

/** Where a level falls on the meter, 0 empty to 1 full scale. */
export const meterOf = (level: number) => (level <= 0 ? 0 : Math.max(0, Math.min(1, 1 - (20 * Math.log10(level)) / FLOOR)));

/** A track's level at `t` (0–1 of full scale, past 1 when it clips): its clips' peaks over `span` seconds before it,
 * each at its own volume and the track's, summed as uncorrelated sounds. Null while a clip's peaks are read. Pure but for
 * `peak`. */
export function trackLevel(
  clips: readonly RowClip[],
  t: number,
  span: number,
  gain: number,
  peak: (wave: NonNullable<RowClip['wave']>, t: number, span: number) => number | null,
): number | null {
  let power = 0;
  for (const c of clips) {
    if (!c.wave || c.muted || t < c.start || t - span >= c.end) continue;
    const at = Math.min(t, c.end) - c.start;
    const p = peak(c.wave, at, Math.min(span, at));
    if (p === null) return null;
    const v = p * gainAt(c.wave.volume, at) * gain;
    power += v * v;
  }
  return Math.sqrt(power);
}
