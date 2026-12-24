/// <reference types="vite/types/importMeta.d.ts" />

import { parseCube, type Cube } from '../../core/grade.ts';
import type { PageLook } from '../../core/colour-interpretations.ts';
import { ycbcr } from '../../runtime/engine-media.ts';

// Only load the look used by this file. Keep its parsed table for the other frames of a strip.
// The Hub operation bundle imports this module without Vite and never loads a camera look.
const looks = () => import.meta.glob('../../core/colour-luts/*.cube', { query: '?url', import: 'default', eager: true }) as Record<string, string>;
const tables = new Map<string, Cube>();

/** The table a file's stills are drawn with (ops/input-look.ts Look): a camera interpretation's, fetched by its id
 * from core/colour-luts; a colour configuration's space's, baked by the engine's own code and handed over as text. */
export async function cameraLook(look: PageLook | string): Promise<Cube> {
  const id = typeof look === 'string' ? look : look.key;
  const cached = tables.get(id);
  if (cached) return cached;
  if (typeof look !== 'string' && look.cube) {
    const table = parseCube(look.cube);
    tables.set(id, table);
    return table;
  }
  const url = looks()[`../../core/colour-luts/${id}.cube`];
  if (!url) throw new Error(`no colour interpretation ${id}`);
  const response = await fetch(url);
  if (!response.ok) throw new Error(`cannot read colour interpretation ${id}: ${response.status}`);
  const table = parseCube(await response.text());
  tables.set(id, table);
  return table;
}

const code = (v: number, n: number) => Math.min(1, Math.max(0, v)) * (n - 1);

// Walk the tetrahedron from low to high in descending order of the three fractions.
// As in ffmpeg, interpolate linear values before clipping and encoding for display.
function pixel({ size: n, data }: Cube, dst: Uint8ClampedArray, at: number, r: number, g: number, b: number) {
  const x = code(r, n),
    y = code(g, n),
    z = code(b, n);
  const i = Math.min(n - 2, Math.floor(x)),
    j = Math.min(n - 2, Math.floor(y)),
    k = Math.min(n - 2, Math.floor(z));
  let a = x - i,
    m = y - j,
    c = z - k;
  let first = 3,
    middle = 3 * n,
    last = 3 * n * n;
  if (a < m) {
    [a, m] = [m, a];
    [first, middle] = [middle, first];
  }
  if (m < c) {
    [m, c] = [c, m];
    [middle, last] = [last, middle];
  }
  if (a < m) {
    [a, m] = [m, a];
    [first, middle] = [middle, first];
  }
  const base = 3 * (i + n * (j + n * k));
  for (let ch = 0; ch < 3; ch++) {
    const p = base + ch;
    const v = (1 - a) * data[p] + (a - m) * data[p + first] + (m - c) * data[p + first + middle] + c * data[p + first + middle + last];
    dst[at + ch] = 255 * (v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055);
  }
}

export function applyLook(table: Cube, image: ImageData) {
  const d = image.data;
  for (let i = 0; i < d.length; i += 4) pixel(table, d, i, d[i] / 255, d[i + 1] / 255, d[i + 2] / 255);
}

/** Use the engine's planes before the browser can expand limited range or apply a display transfer. */
export async function cameraFrame(frame: VideoFrame, tags: VideoColorSpaceInit, table: Cube): Promise<VideoFrame | null> {
  const planes = await ycbcr(frame, tags, true, {});
  if (!planes) return null;
  const {
    w,
    h,
    bytes,
    ycbcr: { matrix, sixteen, fullRange, sampling },
  } = planes;
  const src = sixteen ? new Uint16Array(bytes.buffer, bytes.byteOffset, bytes.length / 2) : bytes;
  // Planes::codes treats an 8-bit sample as the top bits of a 10-bit code.
  const max = sixteen ? 1023 * 64 : 1023 / 4;
  const center = sixteen ? 32768 : 128;
  const span = fullRange ? max : (max * 224) / 219;
  const [kr, kb] = matrix === 'bt601' ? [0.299, 0.114] : matrix === 'bt2020' ? [0.2627, 0.0593] : [0.2126, 0.0722];
  const cw = sampling === '444' ? w : w / 2;
  const dst = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) {
    const row = w * h + 2 * cw * (sampling === '420' ? y >> 1 : y);
    for (let x = 0; x < w; x++) {
      const i = y * w + x,
        uv = row + 2 * (sampling === '444' ? x : x >> 1);
      const l = src[i] / max;
      const r = l + (2 * (1 - kr) * (src[uv + 1] - center)) / span;
      const b = l + (2 * (1 - kb) * (src[uv] - center)) / span;
      pixel(table, dst, i * 4, r, (l - kr * r - kb * b) / (1 - kr - kb), b);
      dst[i * 4 + 3] = 255;
    }
  }
  return new VideoFrame(dst, {
    format: 'RGBA',
    codedWidth: w,
    codedHeight: h,
    displayWidth: frame.displayWidth,
    displayHeight: frame.displayHeight,
    timestamp: frame.timestamp,
  });
}
