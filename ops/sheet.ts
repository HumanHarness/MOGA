// The sheets an agent and a check look at: stills tiled into one image with ffmpeg (xstack). The tab draws the same
// on a canvas (web/src/sheet.ts).
import fs from 'node:fs';
import path from 'node:path';
import { ANNOTATION } from '../core/labels.ts';
import { FfmpegError, ffmpeg, runFfmpeg } from './ffmpeg.ts';

/** A rendered frame, as a sheet tiles it. */
export type Still = {
  frame: number;
  t: number;
  file: string;
  /** words before its time in a sheet's band */
  label?: string;
  noGlyph?: string;
  unsupportedGlyphs?: string[];
  /** files its `<Html>` pages name that the project does not have: it is drawn without them */
  missing?: string[];
  /** a part circled on it (its own pixels), drawn as an edge in the annotation red */
  region?: { x: number; y: number; w: number; h: number };
  /** the words in its band, in place of its time and frame */
  caption?: string;
};

/** Whether to make a sheet again with no words on it (false for `labels`): an ffmpeg built without freetype has no
 * drawtext. Any other failure is thrown. */
function withoutLabels(e: unknown): false {
  if (e instanceof FfmpegError && e.message.includes('drawtext')) return false;
  throw e;
}

// Contact sheet: label each still with its time and frame, and tile them (ffmpeg xstack), a row as tall as the tallest
// frame is at the tile's width.
export async function contactSheet(files: Still[], out: string, cols = 4, signal?: AbortSignal): Promise<string> {
  const rows = Math.ceil(files.length / cols),
    cells = rows * cols,
    pad = cells - files.length;
  const W = 480;
  const H = Math.max(
    ...files.map((f) => {
      const { w, h } = pictureSize(f.file);
      return Math.round((W * h) / w);
    }),
  );
  const inputs = files.flatMap((f) => ['-i', f.file]);
  // an ffmpeg built without freetype has no drawtext: the sheet is then made without the labels
  const lbl = (labels: boolean) =>
    files.map(
      (f, i) =>
        `[${i}:v]scale=${W}:-1${labels ? `,drawtext=text='${f.t.toFixed(2)}s  f${f.frame}':x=10:y=10:fontsize=22:fontcolor=white:box=1:boxcolor=black@0.55:boxborderw=6` : ''}[v${i}]`,
    );
  const fill = Array.from({ length: pad }, (_, i) => `color=c=gray:s=${W}x${H}:d=1[p${i}]`);
  const all = files.map((_, i) => `[v${i}]`).join('') + Array.from({ length: pad }, (_, i) => `[p${i}]`).join('');
  const layout = Array.from({ length: cells }, (_, i) => `${(i % cols) * W}_${Math.floor(i / cols) * H}`).join('|');
  fs.mkdirSync(path.dirname(out), { recursive: true });
  const tile = (labels: boolean) =>
    runFfmpeg(
      ffmpeg(),
      [
        '-y',
        '-v',
        'error',
        ...inputs,
        '-filter_complex',
        [...lbl(labels), ...fill, `${all}xstack=inputs=${cells}:layout=${layout}:fill=gray`].join(';'),
        '-frames:v',
        '1',
        out,
      ],
      { signal },
    );
  await tile(true).catch((e) => tile(withoutLabels(e)));
  return out;
}

/** A PNG's or a WebP's width and height, from its header (a note keeps its frames as WebP: ops/registry/note-frames.ts). */
export function pictureSize(file: string): { w: number; h: number } {
  const b = fs.readFileSync(file);
  if (b.toString('latin1', 0, 4) === 'RIFF' && b.toString('latin1', 8, 12) === 'WEBP') {
    const kind = b.toString('latin1', 12, 16);
    // lossy: the frame's 14-bit sizes after its start code
    if (kind === 'VP8 ') return { w: b.readUInt16LE(26) & 0x3fff, h: b.readUInt16LE(28) & 0x3fff };
    // lossless: 14-bit width - 1 and height - 1, packed after the signature byte
    if (kind === 'VP8L') {
      const bits = b.readUInt32LE(21);
      return { w: (bits & 0x3fff) + 1, h: ((bits >> 14) & 0x3fff) + 1 };
    }
    // extended: 24-bit canvas width - 1 and height - 1
    return { w: b.readUIntLE(24, 3) + 1, h: b.readUIntLE(27, 3) + 1 };
  }
  return { w: b.readUInt32BE(16), h: b.readUInt32BE(20) };
}
/** What `look` returns: frames tiled cols × rows into one JPEG whose longer side is maxEdge, each with a band under it
 * that names its time and frame (as a video call names each person under their picture: nothing drawn over the frame).
 * One frame alone is that frame, scaled, without a band (its time is in the answer). */
export async function lookSheet(
  files: Still[],
  out: string,
  o: { cols: number; rows: number; maxEdge: number; fit?: boolean; signal?: AbortSignal },
): Promise<string> {
  const one = files.length === 1;
  const cols = one ? 1 : o.cols,
    rows = one ? 1 : o.rows;
  // pictures of different shapes each keep theirs, within tiles of 16:9
  const { w, h } = o.fit && !one ? { w: 16, h: 9 } : pictureSize(files[0].file);
  const band = one ? 0 : 0.14;
  const even = (n: number) => Math.max(2, Math.floor(n / 2) * 2);
  // tiles a few pixels apart, so two frames of the same background do not run into one
  const gap = one ? 0 : 4;
  const cw = even((o.maxEdge - gap * Math.max(cols - 1, rows - 1)) / Math.max(cols, ((rows * h) / w) * (1 + band)));
  const ch = even((cw * h) / w);
  const bh = one ? 0 : even(Math.max(20, ch * band));
  const font = Math.round(bh * 0.55);
  fs.mkdirSync(path.dirname(out), { recursive: true });
  const cells = cols * rows;
  const inputs = files.flatMap((f) => ['-i', f.file]);
  const filter = (labels: boolean) => {
    const tiles = files.map((f, k) => {
      const caption = f.caption ?? `${f.label ? f.label + '  ' : ''}${f.t.toFixed(2)}s  f${f.frame}`;
      // the edge is drawn before the frame is scaled, thick enough to stay about 3 px in the tile
      const r = f.region;
      const box = r
        ? `drawbox=x=${Math.round(r.x)}:y=${Math.round(r.y)}:w=${Math.round(r.w)}:h=${Math.round(r.h)}:color=0x${ANNOTATION.slice(1)}:t=${Math.max(2, Math.round((3 * w) / cw))},`
        : '';
      return `[${k}:v]${box}scale=${cw}:${ch}${o.fit && !one ? `:force_original_aspect_ratio=decrease,pad=${cw}:${ch}:-1:-1:color=0x1c1b1f` : ''}${bh ? `,pad=${cw}:${ch + bh}:0:0:color=0x1c1b1f` : ''}${
        bh && labels ? `,drawtext=text='${caption}':x=(w-text_w)/2:y=${ch}+(${bh}-text_h)/2:fontsize=${font}:fontcolor=0xe6e1e5` : ''
      }[v${k}]`;
    });
    if (one) return tiles[0].replace(/\[v0\]$/, '');
    const pad = Array.from({ length: cells - files.length }, (_, k) => `color=c=0x1c1b1f:s=${cw}x${ch + bh}:d=1[p${k}]`);
    const all = files.map((_, k) => `[v${k}]`).join('') + pad.map((_, k) => `[p${k}]`).join('');
    const layout = Array.from({ length: cells }, (_, k) => `${(k % cols) * (cw + gap)}_${Math.floor(k / cols) * (ch + bh + gap)}`).join('|');
    return [...tiles, ...pad, `${all}xstack=inputs=${cells}:layout=${layout}:fill=0x1c1b1f`].join(';');
  };
  const tile = (labels: boolean) =>
    runFfmpeg(ffmpeg(), ['-y', '-v', 'error', ...inputs, '-filter_complex', filter(labels), '-frames:v', '1', '-q:v', '4', out], { signal: o.signal });
  await tile(true).catch((e) => tile(withoutLabels(e)));
  return out;
}
