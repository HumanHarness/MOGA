// The tab resamples sound itself (web/src/resample.ts): a stretch at a time as it is decoded gives exactly the samples
// the whole at once does (#2083, so a long recording is never held whole), and the whole gives what it always gave.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { resample, Resampler } from '../web/src/resample.ts';

/** resample as it was before it was built on Resampler: the reference both must keep. */
function before(x: Float32Array, channels: number, from: number, to: number): Float32Array {
  if (from === to) return x;
  const inFrames = Math.floor(x.length / channels);
  const outFrames = Math.floor((inFrames * to) / from);
  const y = new Float32Array(outFrames * channels);
  const step = from / to;
  for (let j = 0; j < outFrames; j++)
    for (let c = 0; c < channels; c++) {
      if (step > 1) {
        const a = Math.floor(j * step);
        const b = Math.min(inFrames, Math.max(a + 1, Math.floor((j + 1) * step)));
        let sum = 0;
        for (let i = a; i < b; i++) sum += x[i * channels + c]!;
        y[j * channels + c] = sum / (b - a);
      } else {
        const p = j * step;
        const i = Math.floor(p);
        const f = p - i;
        const n = Math.min(inFrames - 1, i + 1);
        y[j * channels + c] = x[i * channels + c]! * (1 - f) + x[n * channels + c]! * f;
      }
    }
  return y;
}

/** A repeatable sound: the same numbers every run. */
function sound(frames: number, channels: number, seed: number): Float32Array {
  const x = new Float32Array(frames * channels);
  let s = seed;
  for (let i = 0; i < x.length; i++) {
    s = (s * 1103515245 + 12345) % 2147483648;
    x[i] = s / 1073741824 - 1;
  }
  return x;
}

const RATES: [number, number][] = [
  [48000, 16000],
  [44100, 16000],
  [22050, 16000],
  [8000, 16000],
  [44100, 48000],
  [16000, 16000],
];

test('the whole resampled at once is what it was', () => {
  for (const [from, to] of RATES)
    for (const channels of [1, 2]) {
      const x = sound(4801, channels, from + channels);
      assert.deepEqual(resample(x, channels, from, to), before(x, channels, from, to), `${from} → ${to}, ${channels} channels`);
    }
});

test('a stretch at a time, in stretches of any length, gives the same samples as the whole', () => {
  for (const [from, to] of RATES)
    for (const channels of [1, 2]) {
      const x = sound(9000, channels, from * channels);
      const want = before(x, channels, from, to);
      for (const sizes of [[1], [7, 1], [1024], [3, 4096, 2], [9000]]) {
        const r = new Resampler(channels, from, to);
        const parts: Float32Array[] = [];
        for (let at = 0, k = 0; at < x.length / channels; k++) {
          const n = Math.min(sizes[k % sizes.length]!, x.length / channels - at);
          parts.push(r.push(x.slice(at * channels, (at + n) * channels)));
          at += n;
        }
        parts.push(r.end());
        const got = new Float32Array(parts.reduce((n, p) => n + p.length, 0));
        parts.reduce((at, p) => (got.set(p, at), at + p.length), 0);
        assert.deepEqual(got, want, `${from} → ${to}, ${channels} channels, stretches of ${sizes.join(', ')}`);
      }
    }
});
