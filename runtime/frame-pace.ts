// How well the stage keeps up live, second by second of film, while it plays (docs/decisions/studio.md#baked-frames,
// "Live or baked"): of the frames the clock passed through while the page painted them itself (not from a baked
// picture), how many it painted and how many it skipped. A second that skips more than a few frames is one this device
// cannot play live, and only such seconds are worth baking. The host sends each second's count to the Studio
// (runtime/host.ts "pace"; studio/features/live-pace.ts).
// Why frames skipped and not the gaps between frames: on a 144 Hz display a 60 fps film that keeps up still shows some
// frames two refreshes apart, so the gaps' 95th percentile was 28–32 ms on every second of the promo, over any budget
// that still caught the two seconds that dropped 8–14 frames (bench/live-or-bake, section C).

/** One second of film played live: frames painted, frames the clock skipped between them, and the 95th percentile of
 * the gaps between them (ms, for reading only). */
export type SecondPace = { second: number; frames: number; skipped: number; p95Ms: number };

/** Fewer frames than this passed by the clock in a second (a jump into it, a pause): too few to say how it plays.
 * Counted as painted plus skipped: a second so heavy it paints 2 of its 60 frames is the one most worth hearing of. */
export const MIN_FRAMES = 10;

/** The 95th percentile of `ms` (at least one value). */
export function p95(ms: number[]): number {
  const s = [...ms].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.floor(s.length * 0.95))]!;
}

/** Counts the frames painted while playing at `fps`; `emit` hears each second of film once it is left or play stops.
 * A frame shown from a baked picture breaks the run: only live painting is counted. */
export function pacer(fps: number, emit: (p: SecondPace) => void) {
  let second = -1;
  /** The frame number of the last frame painted live in this run, or -1; and when it reached the page. */
  let lastN = -1;
  let last = 0;
  let frames = 0;
  let skipped = 0;
  let gaps: number[] = [];
  const flush = () => {
    if (second >= 0 && frames > 0 && frames + skipped >= MIN_FRAMES)
      emit({ second, frames, skipped, p95Ms: gaps.length ? Math.round(p95(gaps) * 10) / 10 : 0 });
    frames = skipped = 0;
    gaps = [];
  };
  return {
    /** A frame at film time `t` reached the page at `now` (ms); `live` when the stage painted it itself. */
    frame(t: number, live: boolean, now: number) {
      const n = Math.round(t * fps);
      const s = Math.floor(n / fps);
      if (s !== second) {
        // the frames skipped at the end of the second left belong to it
        if (live && lastN >= 0 && s === second + 1) skipped += Math.max(0, s * fps - lastN - 1);
        flush();
        second = s;
      }
      if (!live) {
        lastN = -1;
        return;
      }
      frames++;
      // the frames the clock passed over since the last one painted, those in this second only
      if (lastN >= 0 && n > lastN) {
        skipped += n - Math.max(lastN + 1, s * fps);
        gaps.push(now - last);
      }
      lastN = n;
      last = now;
    },
    /** Play stopped or ended: the second playing is summed up as far as it got. */
    stop() {
      flush();
      second = -1;
      lastN = -1;
    },
  };
}
