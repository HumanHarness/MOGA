// The M3 Expressive linear progress indicator, wavy: a primary line that waves along a flat secondary-container track,
// with a gap between them and, when determinate, a stop dot at the track's end. `value` (0..1) makes it determinate;
// without one it is indeterminate, a waving segment that runs along the track and stretches as it goes. Drawn on a
// canvas each frame while shown (the wave travels), as ui/logo.tsx draws the loading indicator. The line's end follows
// `value` on a spring (progress-follow.ts) rather than jumping to each step, and the wave travels on its own clock, the
// same across value changes; with reduced motion the end goes straight to each step and the wave holds still.
import { batch, Canvas, cleanup, colorScheme, effect, reduceMotion, signal, token, untracked, type Accessor } from 'nsh';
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

const easeInOut = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);

/** An indicator's frame clock while it is shown: `t` (ms, for the indeterminate sweep), `travel` (seconds the wave has
 * travelled, held with reduced motion) and `shown`, `value` as drawn: following it frame by frame, null while it is.
 * Frames run only while something moves (the sweep, a wave that travels when `clock`, the end on its way to the value):
 * a determinate ring at its value asks for no frame and draws nothing again until the value changes, so a progress shown
 * for minutes costs nothing between steps (on the web, every frame drawn is main-thread time). `hold`: the shown value
 * never goes back while it is shown (progress-follow.ts). */
export function progressFrames(value?: Accessor<number | null>, o: { clock?: boolean; hold?: boolean } = {}) {
  const t = signal(0);
  const travel = signal(0);
  const shown = signal<number | null>(null);
  let at: Follow | null = null;
  let last = 0;
  let raf = 0;
  const tick = (now: number) => {
    raf = 0;
    const ms = last ? Math.min(100, now - last) : 0;
    last = now;
    perfTick('progress.frame');
    const still = reduceMotion();
    const v = untracked(() => value?.() ?? null);
    const to = v == null ? null : Math.max(0, Math.min(1, v));
    // the first value is shown as it is; after that the end glides to each new one
    at = to == null ? null : !at || still ? { x: o.hold && at ? Math.max(at.x, to) : to, v: 0 } : follow(at, to, ms, o.hold);
    const x = at ? at.x : null;
    const sweeping = to == null;
    const waving = !!o.clock && !still;
    batch(() => {
      if (sweeping || o.clock) t.set(now);
      if (waving) travel.set(travel() + ms / 1000);
      if (untracked(shown) !== x) shown.set(x);
    });
    if (sweeping || waving || (at && to != null && moving(at, to))) raf = requestAnimationFrame(tick);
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
  return { t: () => t(), travel: () => travel(), shown: () => shown() };
}

export function LinearProgress(props: { value?: Accessor<number | null>; testID?: string }) {
  // the wave travels on its own clock, so the line draws every frame while it shows
  const f = progressFrames(props.value, { clock: true });

  return (
    <Canvas
      style={{ height: HEIGHT, alignSelf: 'stretch' }}
      testID={props.testID}
      draw={(cx, size) => {
        const t = f.t();
        // drawn again when the theme changes, even while it stands still (reduced motion)
        colorScheme();
        const w = size.width;
        const mid = size.height / 2;
        const v = f.shown();
        // the wave's offset comes from its own clock alone, so a new value never shifts it sideways
        const travel = f.travel() * TRAVEL;
        cx.clearRect(0, 0, w, size.height);
        cx.lineCap = 'round';
        cx.lineWidth = THICK;
        const flat = (a: number, b: number, color: string) => {
          if (b - a < 0.5) return;
          cx.strokeStyle = color;
          cx.beginPath();
          cx.moveTo(a + THICK / 2, mid);
          cx.lineTo(Math.max(a + THICK / 2, b - THICK / 2), mid);
          cx.stroke();
        };
        const wavy = (a: number, b: number, length: number) => {
          if (b - a < 0.5) return;
          const phase = travel % length;
          cx.strokeStyle = token('primary') as string;
          cx.beginPath();
          const x0 = a + THICK / 2;
          const x1 = Math.max(x0, b - THICK / 2);
          // the wave eases in over its first half wavelength, so a short line starts flat rather than on a crest; points sit
          // on whole pixels from the start and the last one exactly at the end, so a moving end never reshapes the line
          const at = (x: number) => {
            const fade = Math.min(1, (x - x0) / (length / 2), (x1 - x) / (length / 2));
            return mid + Math.sin(((x - phase) / length) * Math.PI * 2) * AMP * Math.max(0, fade);
          };
          cx.moveTo(x0, at(x0));
          for (let x = x0 + 1; x < x1; x += 1) cx.lineTo(x, at(x));
          if (x1 > x0) cx.lineTo(x1, at(x1));
          cx.stroke();
        };
        const track = token('secondary-container') as string;
        if (v != null) {
          const end = Math.max(0, Math.min(1, v)) * w;
          wavy(0, end, WAVE);
          flat(end > 0 ? end + GAP : 0, w, track);
          // the stop dot at the track's end
          cx.fillStyle = token('primary') as string;
          cx.beginPath();
          cx.arc(w - THICK / 2, mid, THICK / 2, 0, Math.PI * 2);
          cx.fill();
        } else {
          const p = (t % SWEEP) / SWEEP;
          const head = easeInOut(Math.min(1, p * 1.25)) * (w + w * 0.2);
          const tail = easeInOut(Math.max(0, p * 1.25 - 0.25)) * (w + w * 0.2);
          const a = Math.max(0, tail - w * 0.2);
          const b = Math.min(w, head);
          if (a > 0) flat(0, a - GAP, track);
          wavy(a, b, WAVE_INDETERMINATE);
          flat(b < w ? b + GAP : w, w, track);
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
  const f = progressFrames(props.value, { hold: props.hold });
  return (
    <Canvas
      style={{ width: size, height: size }}
      testID={props.testID}
      draw={(cx, box) => {
        const t = f.t();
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
          const end = top + Math.PI * 2 * Math.max(0, Math.min(1, v));
          const gap = (line + 2) / r;
          if (v < 1) {
            cx.strokeStyle = token(props.track?.() ?? 'secondary-container') as string;
            cx.beginPath();
            cx.arc(c.x, c.y, r, end + (v > 0 ? gap : 0), top + Math.PI * 2 - gap);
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
        cx.arc(c.x, c.y, r, 0, Math.PI * 2);
        cx.stroke();
        // the arc grows to three quarters of the ring and shrinks back each sweep, while the whole turns
        const p = (t % SWEEP) / SWEEP;
        const grow = easeInOut(p < 0.5 ? p * 2 : 2 - p * 2);
        const length = Math.PI * 2 * (0.1 + 0.65 * grow);
        // the tail catches up while it shrinks, and each sweep starts where the last one's tail stopped
        const caught = Math.floor(t / SWEEP) + (p < 0.5 ? 0 : 1 - grow);
        const start = (t / 1000) * Math.PI * 2 * 0.8 + Math.PI * 2 * 0.65 * caught;
        cx.strokeStyle = token('primary') as string;
        cx.beginPath();
        cx.arc(c.x, c.y, r, start, start + length);
        cx.stroke();
      }}
    />
  );
}
