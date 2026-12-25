// The M3 Expressive linear progress indicator, wavy: a primary line that waves along a flat secondary-container track,
// with a gap between them and, when determinate, a stop dot at the track's end. `value` (0..1) makes it determinate;
// without one it is indeterminate, a waving segment that runs along the track and stretches as it goes. What never stops
// (the travelling wave, the sweep, the turning ring) is animated values the canvas reads as the platform draws it, so an
// indicator shown for minutes runs no JS and sends nothing: drawn from JS on every frame, one bar kept the app at work
// for as long as it showed (#2832). The line's end follows `value` on a spring (progress-follow.ts) rather than jumping
// to each step, and the wave travels on its own clock, the same across value changes; with reduced motion the end goes
// straight to each step and the wave holds still.
import {
  Canvas,
  cleanup,
  colorScheme,
  createAnimatedValue,
  Easing,
  effect,
  reduceMotion,
  signal,
  token,
  untracked,
  type Accessor,
  type AnimatedNode,
} from 'nsh';
import { follow, moving, type Follow } from './progress-follow';
import { tick as perfTick } from '../perf';

/** M3E's sizes, in px: track thickness, wave amplitude and wavelength, the gap before the track, the stop dot. */
const THICK = 4;
const AMP = 3;
const WAVE = 40;
const WAVE_INDETERMINATE = 20;
const GAP = 4;
const HEIGHT = THICK + AMP * 2 + 2;
/** One indeterminate sweep, and the wave's travel (px per second). */
const SWEEP = 1800;
const TRAVEL = 30;

const ease = Easing.inOut(Easing.cubic);
const TURN = Math.PI * 2;
/** One turn in steps, and the wave's height at each: where the moving line's end is, its cap is on the wave. */
const STEPS = Array.from({ length: 33 }, (_, i) => i / 32);
const WAVE_AT = STEPS.map((u) => Math.sin(u * TURN) * AMP);
/** The indeterminate ring: the turns it makes in a sweep, the turns its tail catches up by in one, and the sweeps after
 * which both are back where they began, so the loop has no seam. */
const RING_TURN = 1.44;
const RING_CATCH = 0.65;
const RING_SWEEPS = 100;

/** A value the platform runs from 0 to `to` in `ms`, over and over, while it is told to `run`. */
function looping(to: number, ms: number) {
  const value = createAnimatedValue(0);
  let running = false;
  const run = (on: boolean) => {
    if (on === running) return;
    running = on;
    if (on) void value.keyframes([0, to], { duration: ms, easing: Easing.linear, iterations: 'infinite' });
    else void value.stop();
  };
  return { value, run };
}

/** `value` as an indicator draws it: following it frame by frame, null while it is. Frames run only while the end is on
 * its way to the value: one at its value, or without a value, asks for none and draws nothing again until the value
 * changes. `hold`: the shown value never goes back while it is shown (progress-follow.ts). `loops`: told whether there is
 * a value, and whether motion is reduced, when either changes, to run what the platform plays by itself. */
export function progressFrames(value?: Accessor<number | null>, o: { hold?: boolean; loops?: (measured: boolean, still: boolean) => void } = {}) {
  const shown = signal<number | null>(null);
  let at: Follow | null = null;
  let last = 0;
  let raf = 0;
  const tick = (now: number) => {
    raf = 0;
    const ms = last ? Math.min(100, now - last) : 0;
    last = now;
    perfTick('progress.frame');
    const v = untracked(() => value?.() ?? null);
    const to = v == null ? null : Math.max(0, Math.min(1, v));
    // the first value is shown as it is; after that the end glides to each new one
    at = to == null ? null : !at || reduceMotion() ? { x: o.hold && at ? Math.max(at.x, to) : to, v: 0 } : follow(at, to, ms, o.hold);
    const x = at ? at.x : null;
    if (untracked(shown) !== x) shown.set(x);
    o.loops?.(x != null, reduceMotion());
    if (at && to != null && moving(at, to)) raf = requestAnimationFrame(tick);
    // asleep: the next frame after a wake moves nothing, as the first one
    else last = 0;
  };
  // a new value (or reduced motion turned on or off) wakes it
  effect(() => {
    value?.();
    reduceMotion();
    if (!raf) raf = requestAnimationFrame(tick);
  });
  cleanup(() => raf && cancelAnimationFrame(raf));
  return { shown: () => shown() };
}

export function LinearProgress(props: { value?: Accessor<number | null>; testID?: string }) {
  const start = createAnimatedValue(0);
  const travel = looping(WAVE, (WAVE / TRAVEL) * 1000);
  const sweep = looping(1, SWEEP);
  const f = progressFrames(props.value, {
    loops: (measured, still) => {
      travel.run(!still);
      sweep.run(!measured);
    },
  });

  return (
    <Canvas
      style={{ height: HEIGHT, alignSelf: 'stretch' }}
      testID={props.testID}
      draw={(cx, size) => {
        // drawn again when the theme changes, even while it stands still
        colorScheme();
        const w = size.width;
        if (!w) return;
        const mid = size.height / 2;
        const v = f.shown();
        const track = token('secondary-container') as string;
        const ink = token('primary') as string;
        cx.clearRect(0, 0, w, size.height);
        cx.lineCap = 'round';
        cx.lineWidth = THICK;
        /** Draws `line` between `a` and `b` (none when they meet), with a round cap at each end, `y` high there. */
        const between = (a: AnimatedNode, b: AnimatedNode, color: string, y: (x: AnimatedNode) => AnimatedNode | number, line: () => void) => {
          const long = b.sub(a).interpolate({ inputRange: [0, w], outputRange: [0, w] });
          const cap = long.interpolate({ inputRange: [0, THICK], outputRange: [0, THICK / 2] });
          const from = a.add(cap);
          cx.save();
          cx.beginPath();
          cx.rect(from, 0, long.sub(cap.mul(2)), size.height);
          cx.clip();
          cx.strokeStyle = color;
          line();
          cx.restore();
          cx.fillStyle = color;
          for (const x of [from, a.add(long).sub(cap)]) {
            cx.beginPath();
            cx.arc(x, y(x), cap, 0, TURN);
            cx.fill();
          }
        };
        const flat = (a: AnimatedNode, b: AnimatedNode) =>
          between(
            a,
            b,
            track,
            () => mid,
            () => {
              cx.beginPath();
              cx.moveTo(0, mid);
              cx.lineTo(w, mid);
              cx.stroke();
            },
          );
        // one wave as long as the track, a wavelength more at its start, that travels under the line's two ends
        const wavy = (a: AnimatedNode, b: AnimatedNode, length: number) => {
          const phase = travel.value.mod(length);
          const height = (x: AnimatedNode) => x.sub(phase).mod(length).div(length).interpolate({ inputRange: STEPS, outputRange: WAVE_AT }).add(mid);
          between(a, b, ink, height, () => {
            cx.translate(phase, 0);
            cx.beginPath();
            cx.moveTo(-length, mid);
            for (let x = 1 - length; x <= w; x++) cx.lineTo(x, mid + Math.sin((x / length) * TURN) * AMP);
            cx.stroke();
          });
        };
        if (v != null) {
          const end = start.add(v * w);
          if (v > 0) wavy(start, end, WAVE);
          flat(v > 0 ? end.add(GAP) : start, start.add(w));
          // the stop dot at the track's end, until the line gets there
          if (v * w + GAP < w - THICK) {
            cx.fillStyle = ink;
            cx.beginPath();
            cx.arc(w - THICK / 2, mid, THICK / 2, 0, TURN);
            cx.fill();
          }
        } else {
          // the head sets off first and the tail follows a quarter behind, both past the track's end
          const reach = w * 1.2;
          const b = sweep.value
            .interpolate({ inputRange: [0, 0.8], outputRange: [0, reach], easing: ease })
            .interpolate({ inputRange: [0, w], outputRange: [0, w] });
          const a = sweep.value
            .interpolate({ inputRange: [0.2, 1], outputRange: [0, reach], easing: ease })
            .interpolate({ inputRange: [w * 0.2, reach], outputRange: [0, w] });
          flat(start, a.sub(GAP));
          wavy(a, b, WAVE_INDETERMINATE);
          flat(b.add(GAP), start.add(w));
        }
      }}
    />
  );
}

/** The M3 circular progress indicator, small (an icon's size). Without a value, or while it is null, an arc on a faint
 * track that turns and grows and shrinks as it goes, for a wait that has no measure, as a sync; with one (0..1), the
 * arc runs clockwise from the top that far, the track after it past a gap, as M3's determinate ring. */
export function CircularProgress(props: {
  size?: number;
  value?: Accessor<number | null>;
  track?: Accessor<'secondary-container' | 'surface-container-lowest'>;
  /** never goes back while it shows (how far a batch of work has got, which more work may join) */
  hold?: boolean;
  testID?: string;
}) {
  const size = props.size ?? 16;
  const sweeps = looping(RING_SWEEPS, SWEEP * RING_SWEEPS);
  const f = progressFrames(props.value, { hold: props.hold, loops: (measured) => sweeps.run(!measured) });
  return (
    <Canvas
      style={{ width: size, height: size }}
      testID={props.testID}
      draw={(cx, box) => {
        // drawn again when the theme changes, even while it stands still at its value
        colorScheme();
        const line = Math.max(2, Math.round(size / 8));
        const r = Math.min(box.width, box.height) / 2 - line / 2;
        const c = { x: box.width / 2, y: box.height / 2 };
        cx.clearRect(0, 0, box.width, box.height);
        cx.lineCap = 'round';
        cx.lineWidth = line;
        const v = f.shown();
        if (v != null) {
          // determinate: the active arc from twelve o'clock, then a gap, the track, a gap
          const top = -Math.PI / 2;
          const end = top + TURN * Math.max(0, Math.min(1, v));
          const gap = (line + 2) / r;
          if (v < 1) {
            cx.strokeStyle = token(props.track?.() ?? 'secondary-container') as string;
            cx.beginPath();
            cx.arc(c.x, c.y, r, end + (v > 0 ? gap : 0), top + TURN - gap);
            cx.stroke();
          }
          if (v > 0) {
            cx.strokeStyle = token('primary') as string;
            cx.beginPath();
            cx.arc(c.x, c.y, r, top, end);
            cx.stroke();
          }
          return;
        }
        cx.strokeStyle = token(props.track?.() ?? 'secondary-container') as string;
        cx.beginPath();
        cx.arc(c.x, c.y, r, 0, TURN);
        cx.stroke();
        // the arc grows to three quarters of the ring and shrinks back each sweep, while the whole turns
        const p = sweeps.value.mod(1);
        const length = p.interpolate({ inputRange: [0, 0.5, 1], outputRange: [0.1, 0.75, 0.1], easing: ease });
        // the tail catches up while it shrinks, and each sweep starts where the last one's tail stopped
        const caught = sweeps.value.sub(p).add(p.interpolate({ inputRange: [0.5, 1], outputRange: [0, 1], easing: ease }));
        const start = sweeps.value.mul(RING_TURN).add(caught.mul(RING_CATCH)).mod(1);
        cx.strokeStyle = token('primary') as string;
        cx.beginPath();
        cx.arc(c.x, c.y, r, start.mul(TURN), start.add(length).mul(TURN));
        cx.stroke();
      }}
    />
  );
}
