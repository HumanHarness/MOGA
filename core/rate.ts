// Frame rates as fractions (docs/decisions/media.md#ticks). A composition's fps is any number from 1 to 120, but a
// decimal near a standard rate means that rate: 29.97 is 30000/1001, 23.976 is 24000/1001, 59.94 is 60000/1001, as
// broadcast and cameras define them. compile() turns meta.fps into the exact value, so frame / fps is the frame's true
// time everywhere; ffmpeg is handed the fraction (rateArg), never the decimal. The engine's twin is engine/format/src/time.rs.

export type Rate = { num: number; den: number };

/** The rates film, television and phones use. */
const STANDARD: Rate[] = [
  { num: 24000, den: 1001 },
  { num: 24, den: 1 },
  { num: 25, den: 1 },
  { num: 30000, den: 1001 },
  { num: 30, den: 1 },
  { num: 48, den: 1 },
  { num: 50, den: 1 },
  { num: 60000, den: 1001 },
  { num: 60, den: 1 },
  { num: 120000, den: 1001 },
  { num: 120, den: 1 },
];

const gcd = (a: number, b: number): number => (b ? gcd(b, a % b) : a);

/** The rate a number means: a standard rate within `tolerance` of it (0.005 for one a person typed), else the number to
 * a thousandth, as a reduced fraction. */
export function rateOf(fps: number, tolerance = 0.005): Rate {
  let best: Rate | undefined;
  for (const r of STANDARD) {
    const off = Math.abs(r.num / r.den - fps);
    if (off <= tolerance && (!best || off < Math.abs(best.num / best.den - fps))) best = r;
  }
  if (best) return best;
  const num = Math.max(1, Math.round(fps * 1000)),
    g = gcd(num, 1000);
  return { num: num / g, den: 1000 / g };
}

/** The exact frames per second a composition's fps means (29.97 → 30000/1001 = 29.97002997…). */
export const exactFps = (fps: number): number => {
  const r = rateOf(fps);
  return r.num / r.den;
};

/** The rate as ffmpeg takes it: `30000/1001`, `30`. */
export const rateArg = (fps: number): string => {
  const r = rateOf(fps);
  return r.den === 1 ? String(r.num) : `${r.num}/${r.den}`;
};

/** How long `n` frames last at `fps`, in seconds as a TSX composition's duration is written: to a microsecond, rounded
 * down, so the engine counts exactly `n` frames (one more microsecond past 1001/30000 s would be a second frame at 29.97). */
export const framesSeconds = (n: number, fps: number): number => {
  const r = rateOf(fps);
  return Math.floor((n * r.den * 1e6) / r.num + 1e-6) / 1e6;
};

/** The frame that starts at `s` seconds, as an edit writes a time in frames, or null when none does within
 * `near`. By default that is a time rounded to milliseconds, or worked out at a rate's label (n / 29.97 drifts from the
 * frame's own n × 1001 / 30000 by a millionth of it): of a recording's keyframes, a millisecond apart or more, no two are
 * one frame. */
export function frameAt(s: number, fps: number, near = 5.01e-4 + Math.abs(s) * 2e-6): number | null {
  const n = Math.round(s * fps);
  return Math.abs(framesSeconds(n, fps) - s) < near ? n : null;
}

/** A composition's duration as new_composition and set_format take it (seconds, "2.5s" or whole frames, "1f") in
 * seconds at `fps`: frames by framesSeconds, so a one-frame composition is exactly one frame. */
export function durationSeconds(v: number | string, fps: number): number {
  const m = typeof v === 'number' ? null : /^\s*(\d+(?:\.\d+)?)\s*([fs]?)\s*$/.exec(v);
  if (typeof v === 'string' && !m) throw new Error(`bad duration ${JSON.stringify(v)}: use seconds (5) or frames ("1f")`);
  const s = m ? (m[2] === 'f' ? framesSeconds(Math.round(Number(m[1])), fps) : Number(m[1])) : (v as number);
  if (!(s > 0)) throw new Error(`a composition lasts at least one frame: ${JSON.stringify(v)}`);
  return s;
}

/** The rate as a person reads it: 29.97, 23.976, 30. */
export const fpsLabel = (fps: number): string => String(+fps.toFixed(3));

/** The frame nearest a time stated by a container (`units` of a `num/den` second time base) on a grid of `fps`, halves
 * away from zero: how ffmpeg's fps filter places a source frame, computed exactly (no float lands a hair under a half). */
export function nearestFrame(units: number, timeBase: Rate, fps: number): number {
  const r = rateOf(fps);
  const n = BigInt(Math.round(units)) * BigInt(timeBase.num) * BigInt(r.num),
    d = BigInt(timeBase.den) * BigInt(r.den);
  const a = n < 0n ? -n : n;
  const f = (2n * a + d) / (2n * d);
  return Number(n < 0n ? -f : f);
}

/** Drop-frame timecode is for 29.97, 59.94 and 119.88: a rate over 1001 whose rounded base is a multiple of 30 (23.976
 * has none). It skips base / 15 frame numbers at each minute but every tenth, so the clock keeps to real time. */
export function dropFrame(fps: number): boolean {
  const r = rateOf(fps);
  return r.den === 1001 && Math.round(r.num / r.den) % 30 === 0;
}

/** Frame `f` as timecode at `fps`: HH:MM:SS:FF, or HH:MM:SS;FF in drop-frame (29.97 frame 107892 is 01:00:00;00). */
export function timecode(f: number, fps: number): string {
  const r = rateOf(fps);
  const base = Math.ceil(r.num / r.den);
  let n = Math.max(0, Math.floor(f));
  const drop = dropFrame(fps);
  if (drop) {
    const skip = base / 15,
      perMinute = base * 60 - skip,
      perTen = perMinute * 10 + skip;
    const tens = Math.floor(n / perTen),
      rest = n % perTen;
    n += skip * 9 * tens + (rest > skip ? skip * Math.floor((rest - skip) / perMinute) : 0);
  }
  const ff = n % base,
    s = Math.floor(n / base);
  const two = (x: number) => String(x).padStart(2, '0');
  return `${two(Math.floor(s / 3600))}:${two(Math.floor(s / 60) % 60)}:${two(s % 60)}${drop ? ';' : ':'}${two(ff)}`;
}

/** The frame rate of footage from ffprobe's average (`30000/1001`, or a rate averaged from rounded time stamps such as
 * `2997/100`): a standard rate within 0.5 %, else the average to a thousandth; to three decimals, as fps is written. */
export function footageFps(avg: string | undefined): number | undefined {
  const [a, b] = String(avg ?? '')
    .split('/')
    .map(Number);
  const fps = b ? a / b : a;
  if (!(fps >= 1 && fps <= 240)) return undefined;
  const r = rateOf(fps, fps * 0.005);
  return +(r.num / r.den).toFixed(3);
}
