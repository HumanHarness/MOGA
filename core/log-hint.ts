// Whether a video's frames look like camera Log footage whose file says nothing about it (docs/decisions/colour.md
// section 5, "A suspected Log clip"). The answer is only a hint for a person: it never sets an interpretation, since
// the picture alone cannot tell one curve from another, nor Log from a flat grade.
//
// It reads the frames as code values (Y′ code / 1023 whatever the file's range, as `Planes::codes` reads a Log clip),
// a few frames shrunk to about 160 samples across so the sensor's noise averages out, and asks three things of them:
// - Lifted black: every maker's Log curve puts black at code 92–128 (S-Log3, LogC3 and LogC4, D-Log and F-Log at about
//   95, V-Log and Canon Log 3 at about 128), and even an H.264 proxy that squeezes a full-range clip into limited
//   range keeps it over 140 of 1023, where SDR video sits at code 64 (BT.709's black) or under it.
// - Low saturation: a camera gamut is wider than BT.709 and the Log curve flattens contrast, so chroma stays near
//   neutral. Blender's "Tears of Steel", whose grade lifts its blacks to about code 120, is told apart by this.
// - Not flat: a screen recording, a title card or a still slide piles most of its samples on one code; footage
//   from a camera never does.
// - Highlights under SDR white: an SDR picture's brightest 1 % nearly always reaches white (code 940 of 1023 in
//   limited range), while a Log curve keeps code 940 for scene light many stops over grey. A daylight scene with no
//   deep shadows lifts an SDR clip's blacks as Log lifts them (the GH6's Standard profile at 0.115) and is told
//   apart by this.
//
// Calibrated on 2026-12-18 against 17 ALEXA 35 LogC4 H.264 proxies of ARRI's "Encounters" samples, those clips
// re-encoded through S-Log3, V-Log, LogC3, D-Log, Canon Log 2 and 3, Apple Log and F-Log, the GH6 V-Log samples
// DPReview published beside the same scenes in its Standard and Cinelike D2 profiles, and as SDR Netflix's
// "Chimera" (31 stretches, 8- and 10-bit), "Tears of Steel" (36 stretches) and MOGA's own screen recordings.

/** How many sampled pixels fell on each code: Y′ (code / 1023 on 1024 bins) and chroma's distance from neutral,
 * √(Cb² + Cr²) on the same scale (1024 bins over 0–1). */
export type CodeCounts = { luma: Uint32Array; chroma: Uint32Array };

export const BINS = 1024;
/** How wide the frames are sampled: enough for percentiles, small enough to average out a sensor's noise. */
export const SAMPLE_WIDTH = 160;
/** How many frames, one from the middle of each equal stretch of the clip. */
export const SAMPLE_FRAMES = 5;

/** The lowest 1 % of Y′ at least this (code 92 of 1023): Log's lifted black. */
const BLACK = 0.09;
/** 90 % of the samples' chroma within this of neutral. ARRI's LogC4 samples reach 0.083 on their key frames; a curve
 * with more contrast than LogC4 (S-Log3's spread of codes is about 1.3 times LogC4's on the same scenes) spreads chroma
 * as much, while the SDR films sit at 0.11 ("Tears of Steel") and 0.12 ("Chimera"). */
const CHROMA = 0.1;
/** At most this share of samples on any one Y′ code. */
const FLAT = 0.15;
/** The brightest 1 % of Y′ at most this (code 921 of 1023). ARRI's LogC4 samples reach 0.684 and the GH6's V-Log 0.573;
 * SDR reaches 0.882 ("Chimera") to 0.922 (the GH6's Standard). A Log clip whose brightest 1 % is light far over grey
 * (S-Log3 puts 16 times grey at 0.90) can miss the hint; the cost is a notice not shown. */
const WHITE = 0.9;
/** Fewer samples than this say nothing (a tiny or unreadable clip). */
const ENOUGH = 2000;

export const emptyCounts = (): CodeCounts => ({ luma: new Uint32Array(BINS), chroma: new Uint32Array(BINS) });

/** Counts one sample: Y′, Cb and Cr as code / full scale (0–1, chroma's neutral at 0.5). */
export function count(c: CodeCounts, y: number, cb: number, cr: number) {
  c.luma[bin(y)]!++;
  c.chroma[bin(Math.hypot(cb - 0.5, cr - 0.5))]!++;
}
const bin = (v: number) => Math.min(BINS - 1, Math.max(0, Math.round(v * (BINS - 1))));

function quantile(h: Uint32Array, total: number, q: number): number {
  let seen = 0;
  for (let i = 0; i < h.length; i++) if ((seen += h[i]!) >= q * total) return i / (BINS - 1);
  return 1;
}

/** What the samples measure: the lowest 1 % of Y′ (black), the highest 1 % (white), 90 % of chroma (chroma), the
 * biggest share on one code. */
export type CodeMeasures = { black: number; white: number; chroma: number; flat: number; samples: number };

export function measure(c: CodeCounts): CodeMeasures {
  let samples = 0,
    most = 0;
  for (const n of c.luma) {
    samples += n;
    most = Math.max(most, n);
  }
  return {
    black: +quantile(c.luma, samples, 0.01).toFixed(3),
    white: +quantile(c.luma, samples, 0.99).toFixed(3),
    chroma: +quantile(c.chroma, samples, 0.9).toFixed(3),
    flat: samples ? +(most / samples).toFixed(3) : 0,
    samples,
  };
}

/** Whether the measures look like Log; `why` names what rules it out, in English, for an agent. */
export function looksLog(m: CodeMeasures): { looksLog: boolean; why: string } {
  if (m.samples < ENOUGH) return { looksLog: false, why: 'too few frames could be read' };
  if (m.black < BLACK) return { looksLog: false, why: `its blacks reach code ${Math.round(m.black * 1023)}, under any Log curve's black` };
  if (m.chroma > CHROMA) return { looksLog: false, why: 'its colours are too saturated for Log' };
  if (m.white > WHITE) return { looksLog: false, why: `its highlights reach code ${Math.round(m.white * 1023)}, the white of SDR video` };
  if (m.flat > FLAT) return { looksLog: false, why: 'most of it is one flat tone, as a screen recording or a title is' };
  return { looksLog: true, why: 'its blacks are lifted and its colours are flat, as Log footage is' };
}

/** A frame's Y′CbCr planes as the engine takes them (runtime/engine-media.ts `ycbcr`): Y′ for each pixel, then Cb and Cr
 * interleaved at the chroma's own size; 8-bit bytes, or 16-bit samples with the code in the top bits. */
export type Planes = { bytes: Uint8Array; w: number; h: number; sixteen: boolean; sampling: '420' | '422' | '444' };

/** Counts a frame's planes as codesOf on the desktop does: averaged over square blocks to about SAMPLE_WIDTH across
 * (ffmpeg's area scaling), each block's chroma from the chroma samples under it. */
export function countPlanes(c: CodeCounts, p: Planes) {
  const { w, h } = p;
  const src = p.sixteen ? new Uint16Array(p.bytes.buffer, p.bytes.byteOffset, p.bytes.length >> 1) : p.bytes;
  // 10 bits in the top of 16, as camera-look.ts reads them; an 8-bit code as ffmpeg widens it (255 is full scale)
  const max = p.sixteen ? 1023 * 64 : 255;
  const sx = p.sampling === '444' ? 1 : 2,
    sy = p.sampling === '420' ? 2 : 1;
  const cw = w / sx;
  const block = Math.max(1, Math.round(w / SAMPLE_WIDTH));
  for (let y0 = 0; y0 + block <= h; y0 += block)
    for (let x0 = 0; x0 + block <= w; x0 += block) {
      let luma = 0;
      for (let y = y0; y < y0 + block; y++) for (let x = x0; x < x0 + block; x++) luma += src[y * w + x]!;
      let cb = 0,
        cr = 0,
        n = 0;
      for (let y = Math.floor(y0 / sy); y < Math.ceil((y0 + block) / sy); y++)
        for (let x = Math.floor(x0 / sx); x < Math.ceil((x0 + block) / sx); x++) {
          const at = w * h + 2 * (y * cw + x);
          cb += src[at]!;
          cr += src[at + 1]!;
          n++;
        }
      count(c, luma / (block * block * max), cb / (n * max), cr / (n * max));
    }
}
