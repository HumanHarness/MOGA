// What the play bar and the drags and swipes around a frame move: the preview's playhead (`previewTime`), or a clock of
// its own, as a Marketplace item playing before it is imported has (market-player.tsx). Kept apart so the same bar and
// the same gestures (preview-time.tsx dragTime, preview-wheel.ts) move either.
import { duration, playhead, playing } from '../store';
import { frameRate } from './frame-rate';

export type TimeSource = {
  /** Where it is, in seconds. */
  at: () => number;
  /** Moves it there (inside 0 … length, on a whole frame). */
  seek: (t: number) => void;
  /** How long it is, in seconds (0 while it is not known). */
  length: () => number;
  playing: () => boolean;
  play: (on: boolean) => void;
  fps: () => number;
};

/** The preview's own: the playhead of the composition or asset its tab shows. */
export const previewTime: TimeSource = {
  at: () => playhead(),
  seek: (t) => playhead.set(t),
  length: () => duration(),
  playing: () => playing(),
  play: (on) => playing.set(on),
  fps: () => frameRate(),
};

/** `t` inside 0 … `length`, on a whole frame of `fps`. */
export const onFrame = (t: number, length: number, fps: number) => Math.round(Math.max(0, Math.min(length, t)) * fps) / fps;
