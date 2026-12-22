// A sound's peaks at several resolutions (#2165): a min/max pyramid, as audio editors keep one, worked out by streaming
// the sound (sampleChunks: memory stays the same however long the file is). The finest level holds one bin each BIN
// samples of the sound mixed to one channel at RATE (10 ms); each level above holds one bin each FACTOR of the one
// below, up to a level of at most TOP bins. A bin keeps the lowest and the highest sample (a signed byte each, as the
// Marketplace's peaks: ops/media-meta.ts encodePeaks) and its loudness (the root mean square, in half dB below full
// scale, a byte), which the agent's silence detection reads (find_silence, core/quiet.ts). The timeline draws from
// the level whose bins are just finer than a point at its zoom, a tile of TILE bins at a time (the `waveform`
// operation). Kept per file and worked out as a job by ops/waveform.ts; the Marketplace's peaks of a sound are its
// pyramid summed up (ops/media-info.ts).
import { sampleChunks } from './media-read.ts';
import { encodePeaks } from './media-meta.ts';

/** Samples a second the sound is read at, mixed to one channel: what silence detection reads (find_silence). */
export const RATE = 8000;
/** Samples in a bin of the finest level: 10 ms. */
export const BIN = 80;
/** Bins of a level in one bin of the level above. */
export const FACTOR = 4;
/** A level is the top one once it holds at most this many bins. */
const TOP = 512;
/** Bins in a tile, what the `waveform` operation sends at a time. */
export const TILE = 2048;
/** The format's version: a change makes new folders (ops/waveform.ts), and old ones age out of the cache. */
export const VERSION = 1;
const MAGIC = 'MOGAPKS';
/** Loudness is kept in half dB below full scale; this is silence (-120 dB). */
const QUIET = 240;

/** One level of the pyramid: per bin, the lowest and highest sample (-127…127) and the loudness (half dB below full
 * scale, QUIET for silence). */
export type Level = { min: Int8Array; max: Int8Array; loud: Uint8Array };
export type Pyramid = {
  /** seconds a bin of the finest level spans */
  bin: number;
  factor: number;
  /** finest first */
  levels: Level[];
  /** seconds of sound read */
  duration: number;
};

/** Loudness byte of a mean square (of samples in -1…1). */
const loudOf = (ms: number) => (ms > 1e-12 ? Math.max(0, Math.min(QUIET, Math.round(-10 * Math.log10(ms) * 2))) : QUIET);
/** Mean square of a loudness byte. */
const msOf = (b: number) => (b >= QUIET ? 0 : 10 ** (-b / 20));

/** A growing list of bins, as the sound is read. */
class Bins {
  min = new Int8Array(1024);
  max = new Int8Array(1024);
  ms = new Float32Array(1024);
  n = 0;
  push(lo: number, hi: number, ms: number) {
    if (this.n === this.min.length) {
      const grow = <T extends Int8Array | Float32Array>(a: T, b: T) => (b.set(a), b);
      this.min = grow(this.min, new Int8Array(this.n * 2));
      this.max = grow(this.max, new Int8Array(this.n * 2));
      this.ms = grow(this.ms, new Float32Array(this.n * 2));
    }
    this.min[this.n] = Math.max(-127, Math.min(127, Math.round(lo * 127)));
    this.max[this.n] = Math.max(-127, Math.min(127, Math.round(hi * 127)));
    this.ms[this.n] = ms;
    this.n++;
  }
}

/** The pyramid of samples given a stretch at a time (16-bit mono at RATE). Pure. */
export async function pyramidOf(chunks: AsyncIterable<Int16Array> | Iterable<Int16Array>): Promise<Pyramid> {
  const base = new Bins();
  let [lo, hi, sum, k, read] = [0, 0, 0, 0, 0];
  for await (const c of chunks) {
    read += c.length;
    for (let j = 0; j < c.length; j++) {
      const v = c[j]! / 32768;
      if (v < lo) lo = v;
      if (v > hi) hi = v;
      sum += v * v;
      if (++k === BIN) {
        base.push(lo, hi, sum / BIN);
        [lo, hi, sum, k] = [0, 0, 0, 0];
      }
    }
  }
  if (k) base.push(lo, hi, sum / k);
  const levels: Level[] = [];
  let [min, max, ms] = [base.min.subarray(0, base.n), base.max.subarray(0, base.n), base.ms.subarray(0, base.n)];
  for (;;) {
    levels.push({ min: min.slice(), max: max.slice(), loud: Uint8Array.from(ms, loudOf) });
    if (min.length <= TOP) break;
    const n = Math.ceil(min.length / FACTOR);
    const [a, b, m] = [new Int8Array(n), new Int8Array(n), new Float32Array(n)];
    for (let i = 0; i < n; i++) {
      const [from, to] = [i * FACTOR, Math.min(min.length, (i + 1) * FACTOR)];
      let [l, h, s] = [127, -127, 0];
      for (let j = from; j < to; j++) {
        if (min[j]! < l) l = min[j]!;
        if (max[j]! > h) h = max[j]!;
        s += ms[j]!;
      }
      [a[i], b[i], m[i]] = [l, h, s / (to - from)];
    }
    [min, max, ms] = [a, b, m];
  }
  return { bin: BIN / RATE, factor: FACTOR, levels, duration: read / RATE };
}

/** The pyramid as bytes: a header (magic, version, sample rate, bin, factor, level count, seconds), each level's bin
 * count, then each level's lowest, highest and loudness bytes. */
export function pyramidBytes(p: Pyramid): Uint8Array {
  const head = 36;
  const size = head + 4 * p.levels.length + p.levels.reduce((n, l) => n + 3 * l.min.length, 0);
  const out = new Uint8Array(size);
  const v = new DataView(out.buffer);
  out.set(new TextEncoder().encode(MAGIC), 0);
  [VERSION, RATE, BIN, p.factor, p.levels.length].forEach((x, i) => v.setUint32(8 + 4 * i, x, true));
  v.setFloat64(28, p.duration, true);
  p.levels.forEach((l, i) => v.setUint32(36 + 4 * i, l.min.length, true));
  let at = head + 4 * p.levels.length;
  for (const l of p.levels) {
    out.set(new Uint8Array(l.min.buffer, l.min.byteOffset, l.min.length), at);
    out.set(new Uint8Array(l.max.buffer, l.max.byteOffset, l.max.length), at + l.min.length);
    out.set(l.loud, at + 2 * l.min.length);
    at += 3 * l.min.length;
  }
  return out;
}

/** The pyramid pyramidBytes wrote, or null for bytes of another version or cut short. */
export function readPyramid(b: Uint8Array): Pyramid | null {
  if (b.length < 36 || new TextDecoder().decode(b.subarray(0, 7)) !== MAGIC) return null;
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const [version, rate, bin, factor, count] = [0, 1, 2, 3, 4].map((i) => v.getUint32(8 + 4 * i, true)) as [number, number, number, number, number];
  if (version !== VERSION || !rate || !bin || factor < 2 || !count || count > 64) return null;
  const duration = v.getFloat64(28, true);
  if (b.length < 36 + 4 * count) return null;
  const counts = Array.from({ length: count }, (_, i) => v.getUint32(36 + 4 * i, true));
  let at = 36 + 4 * count;
  if (at + counts.reduce((n, c) => n + 3 * c, 0) > b.length) return null;
  const levels = counts.map((n) => {
    const l = {
      min: new Int8Array(b.buffer.slice(b.byteOffset + at, b.byteOffset + at + n)),
      max: new Int8Array(b.buffer.slice(b.byteOffset + at + n, b.byteOffset + at + 2 * n)),
      loud: b.slice(at + 2 * n, at + 3 * n),
    };
    at += 3 * n;
    return l;
  });
  return { bin: bin / rate, factor, levels, duration };
}

/** The loudness of `seconds` of sound from `from`, each `window` seconds (a whole number of finest bins), in dB below
 * full scale (-120 for silence), for silence detection (core/quiet.ts): the root mean square of the window's samples,
 * the windows starting at the finest bin `from` falls in. */
export function levelsFrom(p: Pyramid, from: number, seconds: number, window: number): Float32Array {
  const l = p.levels[0]!;
  const per = Math.max(1, Math.round(window / p.bin));
  const a = Math.max(0, Math.min(l.loud.length, Math.floor(from / p.bin + 1e-9)));
  const b = Math.max(a, Math.min(l.loud.length, Math.ceil((from + seconds) / p.bin - 1e-9)));
  const out = new Float32Array(Math.ceil((b - a) / per));
  for (let k = 0; k < out.length; k++) {
    const [i, j] = [a + k * per, Math.min(b, a + (k + 1) * per)];
    let s = 0;
    for (let x = i; x < j; x++) s += msOf(l.loud[x]!);
    const ms = s / (j - i);
    out[k] = ms > 1e-12 ? +(10 * Math.log10(ms)).toFixed(2) : -120;
  }
  return out;
}

/** `n` min/max pairs across the whole sound, from the coarsest level that has at least n bins (the Marketplace's peaks,
 * PEAKS of them: ops/media-info.ts). */
export function summary(p: Pyramid, n: number): string {
  const l = [...p.levels].reverse().find((x) => x.min.length >= n) ?? p.levels[0]!;
  // a sound shorter than n of the finest bins has a bin span several pairs
  const count = l.min.length ? n : 0;
  const pairs: [number, number][] = [];
  for (let k = 0; k < count; k++) {
    const from = Math.floor((k * l.min.length) / count);
    const to = Math.max(from + 1, Math.floor(((k + 1) * l.min.length) / count));
    let [lo, hi] = [0, 0];
    for (let j = from; j < to; j++) {
      lo = Math.min(lo, l.min[j]!);
      hi = Math.max(hi, l.max[j]!);
    }
    pairs.push([lo / 127, hi / 127]);
  }
  return encodePeaks(pairs);
}

/** The pyramid of a file's sound, read as it is decoded; it rejects for a file with no sound. */
export async function streamPyramid(file: string, signal?: AbortSignal): Promise<Pyramid> {
  return pyramidOf(sampleChunks(file, { rate: RATE, channels: 1, ...(signal ? { signal } : {}) }));
}

/** A level's tile as the timeline draws it: its bins' lowest and highest, interleaved, as base64 (encodePeaks' form). */
export function tileOf(p: Pyramid, level: number, tile: number): string {
  const l = p.levels[level];
  if (!l) return '';
  const [from, to] = [tile * TILE, Math.min(l.min.length, (tile + 1) * TILE)];
  if (from >= to) return '';
  const b = new Uint8Array((to - from) * 2);
  for (let i = from; i < to; i++) {
    b[2 * (i - from)] = l.min[i]! & 0xff;
    b[2 * (i - from) + 1] = l.max[i]! & 0xff;
  }
  let s = '';
  for (const x of b) s += String.fromCharCode(x);
  return btoa(s);
}
