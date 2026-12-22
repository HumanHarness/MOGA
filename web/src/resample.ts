// Sound at another sample rate, for the tab's reader of sound (media-read.ts), which has no ffmpeg to resample: the
// whole of it at once (resample) or a stretch at a time as it is decoded (Resampler), the two giving the same samples.

/** Samples at another rate: each output frame the mean of the input frames it covers when slower (so a quieter rate
 * keeps no aliasing of what it cannot hold), the line between the two nearest when faster. */
export function resample(x: Float32Array, channels: number, from: number, to: number): Float32Array {
  if (from === to) return x;
  const r = new Resampler(channels, from, to);
  const a = r.push(x);
  const b = r.end();
  const y = new Float32Array(a.length + b.length);
  y.set(a);
  y.set(b, a.length);
  return y;
}

/** resample, a stretch at a time: each push answers the output frames its input completes, end the rest, and together
 * they are exactly what resample gives for the whole. It holds only the input frames the next output frame reads. */
export class Resampler {
  private held = new Float32Array(0);
  /** the input frame held[0] is */
  private base = 0;
  /** input frames seen */
  private seen = 0;
  /** the next output frame */
  private j = 0;
  private readonly channels: number;
  private readonly from: number;
  private readonly to: number;
  private readonly step: number;
  constructor(channels: number, from: number, to: number) {
    this.channels = channels;
    this.from = from;
    this.to = to;
    this.step = from / to;
  }

  push(x: Float32Array): Float32Array {
    if (this.from === this.to) return x;
    const c = this.channels;
    const frames = Math.floor(x.length / c);
    const next = new Float32Array(this.held.length + frames * c);
    next.set(this.held);
    next.set(x.subarray(0, frames * c), this.held.length);
    this.held = next;
    this.seen += frames;
    return this.drain(false);
  }

  end(): Float32Array {
    return this.from === this.to ? new Float32Array(0) : this.drain(true);
  }

  private drain(last: boolean): Float32Array {
    const { channels: c, step, base, seen, held } = this;
    // as many as resample makes of the input seen so far (more input never makes fewer); before the end, only those
    // whose input is all here
    const total = Math.floor((seen * this.to) / this.from);
    const out = new Float32Array(Math.max(0, total - this.j) * c);
    let k = 0;
    let j = this.j;
    for (; j < total; j++) {
      if (step > 1) {
        const a = Math.floor(j * step);
        const want = Math.max(a + 1, Math.floor((j + 1) * step));
        if (!last && want > seen) break;
        const b = Math.min(seen, want);
        for (let ch = 0; ch < c; ch++) {
          let sum = 0;
          for (let i = a; i < b; i++) sum += held[(i - base) * c + ch]!;
          out[k++] = sum / (b - a);
        }
      } else {
        const p = j * step;
        const i = Math.floor(p);
        if (!last && i + 1 >= seen) break;
        const f = p - i;
        const n = Math.min(seen - 1, i + 1);
        for (let ch = 0; ch < c; ch++) out[k++] = held[(i - base) * c + ch]! * (1 - f) + held[(n - base) * c + ch]! * f;
      }
    }
    this.j = j;
    // the next output frame reads from here on
    const first = Math.min(seen, Math.floor(j * step));
    this.held = held.slice((first - base) * c);
    this.base = first;
    return out.subarray(0, k);
  }
}
