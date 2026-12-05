// How the preview plays when it cannot draw every frame in time: it never skips one. Each frame is drawn in turn; when
// the drawing falls behind the clock by more than a few frames, playing stalls (the sound stops, the host is told it
// buffers) and goes on at the pace the frames are drawn, until a run of them comes in on time and the clock (and
// sound) start again from the frame shown. Alongside, the quality of what costs most while playing (motion blur) steps down while frames come late and climbs back once they do not: a hill climb on measured frame times,
// which backs off a step that proved too costly. Both are plain state machines, fed times, so tests drive them exactly.

/** What to do at a tick: the frame to draw, and whether playing stalls or resumes with it; null: nothing is due. */
export type Step = { frame: number; stall?: true; resume?: true } | null;

export class Pacer {
  /** The frame the clock counts from (elapsed 0), and the last frame drawn. */
  private base: number;
  private shown: number;
  /** Frames drawn on time in a row since the stall. */
  private onTime = 0;
  stalled = false;
  stalls = 0;
  /**
   * @param from the first frame to draw
   * @param maxLag frames the drawing may fall behind the clock before playing stalls
   * @param settle frames in a row on time after which a stall ends
   */
  readonly fps: number;
  readonly maxLag: number;
  readonly settle: number;
  constructor(fps: number, from: number, maxLag = 3, settle = 8) {
    this.fps = fps;
    this.maxLag = maxLag;
    this.settle = settle;
    this.base = from;
    this.shown = from - 1;
  }
  /** `elapsed`: seconds on the playing clock since the frame it counts from (anchor). Never skips a frame. */
  step(elapsed: number): Step {
    const due = this.base + Math.floor(elapsed * this.fps + 1e-6);
    // stalled, the next frame is drawn at the next chance: the clock waits for the frames, not they for it
    if (due <= this.shown && !this.stalled) return null;
    const frame = ++this.shown;
    const lag = due - frame;
    if (!this.stalled) {
      if (lag <= this.maxLag) return { frame };
      this.stalled = true;
      this.stalls++;
      this.onTime = 0;
      return { frame, stall: true };
    }
    // on time: the frame before took no more than about a frame (counted from when it began)
    this.onTime = elapsed * this.fps <= 1.5 ? this.onTime + 1 : 0;
    if (this.onTime < this.settle) return { frame };
    this.stalled = false;
    return { frame, resume: true };
  }
  /** The clock counts from this frame again (its elapsed is 0 now): after each frame drawn while stalled, and on resuming. */
  anchor(frame: number) {
    this.base = frame;
  }
}

/**
 * Motion blur at each quality level, best first: copies per element at most (runtime/depth.ts streakFilter), and how
 * long a streak may be (composition pixels; a longer one is shortened along its way). A long streak across a layer
 * that fills the frame is one wide Gaussian, the costliest thing the stage draws; the lowest level draws none.
 */
export type Blur = { taps: number; reach: number };
export const BLUR: Blur[] = [
  { taps: 24, reach: Infinity },
  { taps: 8, reach: 24 },
  { taps: 3, reach: 8 },
  { taps: 1, reach: 0 },
];

export class Quality {
  /** 0 is full quality; higher draws less. */
  level = 0;
  private late: boolean[] = [];
  /** Frames since the level last changed. */
  private since = 0;
  /** Frames on time it takes before trying a better level, doubled each time that try fails. */
  private wait: number;
  /** A better level is being tried: frames late soon after mean it costs too much. */
  private trying = false;
  /**
   * @param max the lowest quality there is
   * @param window frames looked at together
   * @param slack how much over its budget a frame may take before it counts as late
   */
  readonly max: number;
  readonly window: number;
  readonly slack: number;
  constructor(max = BLUR.length - 1, window = 12, slack = 1.5) {
    this.max = max;
    this.window = window;
    this.slack = slack;
    this.wait = 2 * window;
  }
  /** One frame drawn, which took `ms` against a budget of `budget` ms; returns the level for the next one. */
  frame(ms: number, budget: number): number {
    this.late.push(ms > budget * this.slack);
    if (this.late.length > this.window) this.late.shift();
    this.since++;
    const lates = this.late.filter(Boolean).length;
    // a quarter of the frames looked at late, or one many times over its budget (a step at a time is too slow then)
    if ((lates * 4 >= this.window && this.late.length >= Math.min(this.window, 4)) || ms > budget * 6) {
      // late: a step down; a better level just tried that went late is given up for twice as long
      if (this.trying) this.wait = Math.min(this.wait * 2, 16 * this.window);
      this.trying = false;
      return this.set(Math.min(this.max, this.level + 1));
    }
    if (this.trying && this.since >= this.window) {
      this.trying = false;
      this.wait = 2 * this.window;
    }
    if (this.level > 0 && !this.trying && lates === 0 && this.since >= this.wait) {
      this.trying = true;
      return this.set(this.level - 1);
    }
    return this.level;
  }
  private set(level: number) {
    if (level !== this.level) {
      this.level = level;
      this.since = 0;
      this.late = [];
    }
    return this.level;
  }
}

/** What playing needs from the stage. */
export type Playing = {
  fps: number;
  /** The first frame to draw, and the number of frames there are. */
  from: number;
  frames: number;
  /** Starts the sound at t seconds; resolves with its clock (seconds since t), or null where there is none. */
  sound(t: number): Promise<(() => number) | null>;
  /** Stops the sound. */
  hush(): void;
  /** Draws a frame, its motion blur at this quality. */
  draw(frame: number, blur: Blur): void;
  /** Each frame drawn, then null past the last. */
  shown(frame: number | null): void;
  /** Playing stalls (true) or goes on (false). */
  buffering(on: boolean): void;
  /** Whether this playing still goes on (a pause or another play ends it). */
  live(): boolean;
  /** Time a frame leaves over, until `until` (ms on `now`): frames after `frame` can be worked out ahead. */
  spare?(frame: number, until: number): void;
  now?: () => number;
  raf?: (f: () => void) => void;
};

/** Plays: every frame drawn in turn, on the sound's clock (else the page's), stalling instead of skipping (Pacer),
 * with motion blur's quality following the time frames take (Quality). Resolves once the clock has started. */
export async function play(o: Playing): Promise<{ pacer: Pacer; quality: Quality }> {
  const now = o.now ?? (() => performance.now());
  const raf = o.raf ?? ((f: () => void) => void requestAnimationFrame(f));
  const pacer = new Pacer(o.fps, o.from);
  const quality = new Quality();
  // a frame's budget: the composition's rate, at most the screen's
  const budget = 1000 / Math.min(o.fps, 60);
  const page =
    (t0 = now()) =>
    () =>
      (now() - t0) / 1000;
  const heard = await o.sound(o.from / o.fps);
  if (!o.live()) {
    o.hush();
    return { pacer, quality };
  }
  let clock = heard ?? page();
  let drawnAt = -1;
  let restart = 0;
  const tick = () => {
    if (!o.live()) return;
    const began = now();
    const s = pacer.step(clock());
    if (s && s.frame >= o.frames) return o.shown(null);
    raf(tick);
    if (!s) return;
    if (s.stall) {
      restart++;
      o.hush();
      o.buffering(true);
    }
    o.draw(s.frame, BLUR[quality.level]!);
    const at = now();
    if (drawnAt >= 0) quality.frame(at - drawnAt, budget);
    drawnAt = at;
    o.shown(s.frame);
    o.spare?.(s.frame, began + budget * 0.6);
    // stalled, the clock follows the frames drawn: counted from when this one began, so the next is late by as much as
    // this one took too long
    if (pacer.stalled || s.resume) {
      pacer.anchor(s.frame);
      clock = page(began);
    }
    if (s.resume) {
      o.buffering(false);
      const mine = ++restart;
      void o.sound(s.frame / o.fps).then((h) => {
        if (!h || mine !== restart || !o.live() || pacer.stalled) return;
        pacer.anchor(s.frame);
        clock = h;
      });
    }
  };
  raf(tick);
  return { pacer, quality };
}
