// A sound clip as a composition compiles it (core/types.ts `Doc.sounds`): where it sits on the film's clock, the stretch
// of its file it plays, its level, its effects, and how far past its end they ring.
import type { SoundEffect } from './sound-effect.ts';

/**
 * A sound clip on the video's timeline, as compiled from an audio element: src under media/ (or a linked absolute path), at = video seconds it starts,
 * in = seconds into the file, dur = how long it plays (default: to its end), volume (1 = as recorded), fadeIn and
 * fadeOut in seconds. A video element's own sound is here too (`video`), for as long as the element shows.
 */
export type Sound = {
  src: string;
  /** The audio element it was compiled from, or the video element whose own sound it is. */
  id?: string;
  /** The own sound of a video element (id), not an audio element: the timeline draws it with the video, not as a track. */
  video?: true;
  at?: number;
  in?: number;
  dur?: number;
  volume?: number;
  fadeIn?: number;
  fadeOut?: number;
  /** A keyframed volume, in place of volume: [seconds from its start, level] points, joined by straight lines. */
  gain?: [number, number][];
  /** At another speed: [seconds from its start, its file's second] points joined by straight lines, in place of `in + t`. */
  map?: [number, number][];
  /** Its own effects, in order, before its volume (engine/src/effects.rs). */ effects?: SoundEffect[];
  /** Seconds its effects go on sounding once it ends (a `<Reverb>`'s tail, engine/format sound_effects.rs `ring`). */
  tail?: number;
  /** At another speed, whether its pitch moves with it; kept when not said (engine/src/mix.rs `Pitch`). */
  pitch?: 'keep' | 'shift';
};
/** A sound's level t seconds from its start, along its gain points (or its volume). */
export function gainAt(s: Pick<Sound, 'gain' | 'volume'>, t: number): number {
  const g = s.gain;
  if (!g?.length) return s.volume ?? 1;
  if (t <= g[0]![0]) return g[0]![1];
  for (let k = 1; k < g.length; k++) {
    const [b, vb] = g[k]!,
      [a, va] = g[k - 1]!;
    if (t <= b) return b > a ? va + ((vb - va) * (t - a)) / (b - a) : vb;
  }
  return g.at(-1)![1];
}
