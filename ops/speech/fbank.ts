// The speech model's input (#1871): log mel filter bank energies of 16 kHz mono sound, computed as Kaldi computes
// them (the front end SenseVoice was trained with), then stacked and normalised the way the model asks.
//
// Per frame of 25 ms every 10 ms (frames that would run past the end are not made): the samples scaled to 16-bit
// range, their mean removed, pre-emphasis 0.97, a Hamming window, a 512-point FFT, the power spectrum, 80 triangular
// mel bands from 20 Hz to 8 kHz, and the natural log (never below float epsilon). Then low frame rate stacking: each
// output row joins `window` frames starting every `shift` frames (the first frame repeated (window-1)/2 times before
// the start, the last one past the end), and every value is shifted and scaled by the model's own mean and deviation.

export const RATE = 16000;
const FRAME = 400;
const SHIFT = 160;
const FFT = 512;
const BANDS = 80;
const EPS = 1.1920929e-7;

/** The front end's settings, read from the model (sense-voice.ts). */
export type Stacking = { window: number; shift: number; negMean: Float32Array; invStd: Float32Array };

/** Seconds of sound one stacked row stands for. */
export const rowSeconds = (s: Pick<Stacking, 'shift'>) => (s.shift * SHIFT) / RATE;

const hamming = Float64Array.from({ length: FRAME }, (_, i) => 0.54 - 0.46 * Math.cos((2 * Math.PI * i) / (FRAME - 1)));

/** Each band's weights over the first FFT/2 power bins, as Kaldi's MelBanks makes them. */
const bands = (() => {
  const mel = (f: number) => 1127 * Math.log(1 + f / 700);
  const lo = mel(20);
  const hi = mel(RATE / 2);
  const step = (hi - lo) / (BANDS + 1);
  const out: { first: number; w: Float64Array }[] = [];
  for (let b = 0; b < BANDS; b++) {
    const left = lo + b * step;
    const centre = left + step;
    const right = centre + step;
    const w = new Float64Array(FFT / 2);
    let first = -1;
    let last = -1;
    for (let k = 0; k < FFT / 2; k++) {
      const m = mel((k * RATE) / FFT);
      if (m > left && m < right) {
        w[k] = m <= centre ? (m - left) / (centre - left) : (right - m) / (right - centre);
        if (first < 0) first = k;
        last = k;
      }
    }
    out.push({ first, w: w.slice(first, last + 1) });
  }
  return out;
})();

const bits = Math.log2(FFT);
const reversed = Uint16Array.from({ length: FFT }, (_, i) => {
  let r = 0;
  for (let b = 0; b < bits; b++) r |= ((i >> b) & 1) << (bits - 1 - b);
  return r;
});
const cos = Float64Array.from({ length: FFT / 2 }, (_, i) => Math.cos((-2 * Math.PI * i) / FFT));
const sin = Float64Array.from({ length: FFT / 2 }, (_, i) => Math.sin((-2 * Math.PI * i) / FFT));

/** In-place radix-2 FFT of re/im (length FFT). */
function fft(re: Float64Array, im: Float64Array) {
  for (let i = 0; i < FFT; i++) {
    const j = reversed[i]!;
    if (j > i) {
      [re[i], re[j]] = [re[j]!, re[i]!];
      [im[i], im[j]] = [im[j]!, im[i]!];
    }
  }
  for (let size = 2; size <= FFT; size <<= 1) {
    const half = size >> 1;
    const stride = FFT / size;
    for (let start = 0; start < FFT; start += size) {
      for (let k = 0; k < half; k++) {
        const a = start + k;
        const b = a + half;
        const c = cos[k * stride]!;
        const s = sin[k * stride]!;
        const tr = re[b]! * c - im[b]! * s;
        const ti = re[b]! * s + im[b]! * c;
        re[b] = re[a]! - tr;
        im[b] = im[a]! - ti;
        re[a] = re[a]! + tr;
        im[a] = im[a]! + ti;
      }
    }
  }
}

/** The log mel energies of 16 kHz samples in [-1, 1]: frames × 80, row after row. */
export function fbank(samples: Float32Array): { frames: number; data: Float32Array } {
  const frames = samples.length < FRAME ? 0 : 1 + Math.floor((samples.length - FRAME) / SHIFT);
  const data = new Float32Array(frames * BANDS);
  const re = new Float64Array(FFT);
  const im = new Float64Array(FFT);
  for (let f = 0; f < frames; f++) {
    const at = f * SHIFT;
    let mean = 0;
    for (let i = 0; i < FRAME; i++) mean += samples[at + i]! * 32768;
    mean /= FRAME;
    for (let i = FRAME - 1; i >= 0; i--) {
      const x = samples[at + i]! * 32768 - mean;
      const before = i > 0 ? samples[at + i - 1]! * 32768 - mean : x;
      re[i] = (x - 0.97 * before) * hamming[i]!;
    }
    re.fill(0, FRAME);
    im.fill(0);
    fft(re, im);
    for (let b = 0; b < BANDS; b++) {
      const { first, w } = bands[b]!;
      let e = 0;
      for (let k = 0; k < w.length; k++) {
        const x = re[first + k]!;
        const y = im[first + k]!;
        e += w[k]! * (x * x + y * y);
      }
      data[f * BANDS + b] = Math.log(Math.max(e, EPS));
    }
  }
  return { frames, data };
}

/** Stacks and normalises fbank rows as the model reads them: rows × (window × 80). */
export function stack(fb: { frames: number; data: Float32Array }, s: Stacking): { rows: number; dim: number; data: Float32Array } {
  const dim = s.window * BANDS;
  if (fb.frames === 0) return { rows: 0, dim, data: new Float32Array(0) };
  const pad = (s.window - 1) / 2;
  const rows = Math.ceil(fb.frames / s.shift);
  const data = new Float32Array(rows * dim);
  for (let r = 0; r < rows; r++) {
    for (let j = 0; j < s.window; j++) {
      const f = Math.min(fb.frames - 1, Math.max(0, r * s.shift + j - pad));
      const to = r * dim + j * BANDS;
      for (let b = 0; b < BANDS; b++) {
        const i = j * BANDS + b;
        data[to + b] = (fb.data[f * BANDS + b]! + s.negMean[i]!) * s.invStd[i]!;
      }
    }
  }
  return { rows, dim, data };
}
