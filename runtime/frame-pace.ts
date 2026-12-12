// How fast the stage paints live, second by second of film, while it plays (docs/decisions/studio.md#baked-frames,
// "Live or baked"): the gaps between frames it painted itself, not from a baked picture. A second whose frames come
// further apart than the film's frame rate allows is one this device cannot play live, and only such seconds are worth
// baking. The host sends each second's summary to the Studio (runtime/host.ts "pace"; studio/features/live-pace.ts).

/** One second of film played live: how many gaps were timed, and the 95th percentile of them (ms). */
export type SecondPace = { second: number; frames: number; p95Ms: number };

/** Fewer gaps than this in a second (a jump into it, a pause): too few to say how it plays. */
export const MIN_GAPS = 10;

/** The 95th percentile of `ms` (at least one value). */
export function p95(ms: number[]): number {
  const s = [...ms].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.floor(s.length * 0.95))]!;
}

/** Times the frames painted while playing at `fps`; `emit` hears each second of film once it is left or play stops.
 * A frame shown from a baked picture breaks the run: what is timed is only live painting. */
export function pacer(fps: number, emit: (p: SecondPace) => void) {
  let second = -1;
  let last = 0;
  let gaps: number[] = [];
  const flush = () => {
    if (second >= 0 && gaps.length >= MIN_GAPS)
      emit({
        second,
        frames: gaps.length,
        p95Ms: Math.round(p95(gaps) * 10) / 10,
      });
    gaps = [];
  };
  return {
    /** A frame at film time `t` reached the page at `now` (ms); `live` when the stage painted it itself. */
    frame(t: number, live: boolean, now: number) {
      const s = Math.floor(Math.round(t * fps) / fps);
      if (s !== second) {
        flush();
        second = s;
        last = live ? now : 0;
        return;
      }
      if (!live) {
        last = 0;
        return;
      }
      if (last) gaps.push(now - last);
      last = now;
    },
    /** Play stopped or ended: the second playing is summed up as far as it got. */
    stop() {
      flush();
      second = -1;
      last = 0;
    },
  };
}
