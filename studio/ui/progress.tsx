// The M3 Expressive linear progress indicator, wavy: a primary line that waves along a flat secondary-container track,
// with a gap between them and, when determinate, a stop dot at the track's end. `value` (0..1) makes it determinate;
// without one it is indeterminate, a waving segment that runs along the track and stretches as it goes. Drawn on a
// canvas each frame while shown (the wave travels), as ui/logo.tsx draws the loading indicator.
import { Canvas, cleanup, signal, token, type Accessor } from 'nsh';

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

export function LinearProgress(props: { value?: Accessor<number | null>; testID?: string }) {
  const now = signal(0);
  let raf = 0;
  const tick = (t: number) => {
    now.set(t);
    raf = requestAnimationFrame(tick);
  };
  raf = requestAnimationFrame(tick);
  cleanup(() => raf && cancelAnimationFrame(raf));

  return (
    <Canvas
      style={{ height: HEIGHT, alignSelf: 'stretch' }}
      testID={props.testID}
      draw={(cx, size) => {
        const t = now();
        const w = size.width;
        const mid = size.height / 2;
        const v = props.value?.();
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
          const phase = ((t / 1000) * TRAVEL) % length;
          cx.strokeStyle = token('primary') as string;
          cx.beginPath();
          const x0 = a + THICK / 2;
          const x1 = Math.max(x0, b - THICK / 2);
          // the wave eases in over its first half wavelength, so a short line starts flat rather than on a crest
          for (let x = x0; x <= x1 + 0.01; x += 1) {
            const fade = Math.min(1, (x - x0) / (length / 2), (x1 - x) / (length / 2));
            const y = mid + Math.sin(((x - phase) / length) * Math.PI * 2) * AMP * Math.max(0, fade);
            if (x === x0) cx.moveTo(x, y);
            else cx.lineTo(x, y);
          }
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
