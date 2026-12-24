// Where the native stage's film is (native-stage.tsx), as the Studio's messages and the renderer's reports move it. The
// renderer draws `t` while it does not play and plays on from it, so whatever stops a play first moves `t` to where the
// play got to: left at the time the play began, that is drawn until something else is asked for (#2734).
//
// A change to the film that plays does not stop it: the renderer draws the source it has until the new one is there,
// and its clock runs on. The Studio, which plays a loaded stage from the last time it heard, is then answered by the
// play that never stopped: told to the renderer, that time is a frame or more behind what it draws.

export interface StageClock {
  /** the time the renderer is told: what it draws while paused, and where it plays from */
  t: number;
  /** the time shown: `t` while paused, or the film frame last drawn while playing (not told to the renderer, which would
   * start its clock again) */
  now: number;
  /** how many plays were asked: each starts the renderer's clock again from `t`, the same time too (Home while playing
   * from 0:00, a layer's stretch played over) */
  plays: number;
  playing: boolean;
  /** it plays on through a load, and the play asked once that has loaded is this one */
  through: boolean;
}

export type StageMove =
  /** a source to load: a change to the film shown (`same`), which plays on, or another film, for which what plays is
   * held where it got to */
  | { type: 'load'; same: boolean }
  | { type: 'pause' }
  | { type: 'frame'; t?: number }
  | { type: 'play'; t?: number }
  /** the renderer drew this time */
  | { type: 'time'; t: number }
  /** the play came to the end of the film, `duration` when it is known */
  | { type: 'ended'; duration?: number };

export const AT_START: StageClock = { t: 0, now: 0, plays: 0, playing: false, through: false };

export function moved(clock: StageClock, move: StageMove): StageClock {
  switch (move.type) {
    case 'load':
      if (move.same && clock.playing) return { ...clock, through: true };
      return { ...clock, t: clock.now, playing: false, through: false };
    case 'pause':
      return { ...clock, t: clock.now, playing: false, through: false };
    case 'frame':
      return { ...clock, t: move.t ?? 0, now: move.t ?? 0, playing: false, through: false };
    case 'play':
      if (clock.through && move.t === clock.now) return { ...clock, through: false };
      return { t: move.t ?? 0, now: move.t ?? 0, plays: clock.plays + 1, playing: true, through: false };
    case 'time':
      // drawn before the renderer heard of a pause: the film stands where that put it, and the next load holds it there
      return clock.playing ? { ...clock, now: move.t } : clock;
    case 'ended': {
      const end = move.duration ?? clock.now;
      return { ...clock, t: end, now: end, playing: false, through: false };
    }
  }
}
