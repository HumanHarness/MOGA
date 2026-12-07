// A cover's thumbnail: the picture again, 640 pixels wide, as a WebP. A Hub card shows a cover about 330 pixels wide,
// so the 1920×1080 PNG a package packs costs it 8 MB of memory once decoded and 200–700 KB to fetch; its thumbnail
// costs a twelfth of the memory and about 15 KB. The publisher's MOGA makes it when it sends a cover (ops/hub.ts) and
// the Hub keeps it beside the cover; the Hub makes none itself, so it stays a light Worker
// (docs/decisions/hub.md#thumbnails).
import { spawnSync } from 'node:child_process';
import { PNG } from 'pngjs';
import { ffmpeg } from './ffmpeg.ts';
import { THUMB_WIDTH } from './thumb-file.ts';
import { encodeWebp } from './webp.ts';

export { MAX_THUMB, THUMB_WIDTH, thumbFile } from './thumb-file.ts';

/** libwebp's quality: a cover's text stays sharp at a card's size. */
export const THUMB_QUALITY = 80;

type Pixels = { width: number; height: number; data: Uint8Array | Uint8ClampedArray };

const isPng = (b: Uint8Array) => b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47;

/** A picture's pixels: a PNG read here; anything else by the browser in the tab, by ffmpeg (already shrunk) elsewhere. */
async function pixelsOf(bytes: Uint8Array): Promise<Pixels> {
  if (isPng(bytes)) return PNG.sync.read(Buffer.from(bytes));
  if (typeof OffscreenCanvas !== 'undefined') {
    const bmp = await createImageBitmap(new Blob([bytes as Uint8Array<ArrayBuffer>]));
    const c = new OffscreenCanvas(bmp.width, bmp.height).getContext('2d')!;
    c.drawImage(bmp, 0, 0);
    bmp.close();
    return c.getImageData(0, 0, c.canvas.width, c.canvas.height);
  }
  const r = spawnSync(
    ffmpeg(),
    ['-v', 'error', '-i', 'pipe:0', '-frames:v', '1', '-vf', `scale=w='min(${THUMB_WIDTH},iw)':h=-2`, '-f', 'image2pipe', '-c:v', 'png', 'pipe:1'],
    { input: bytes, maxBuffer: 16 * 1024 * 1024, timeout: 15_000 },
  );
  if (r.status || !r.stdout?.length) throw new Error(r.stderr?.toString() || 'ffmpeg read no picture');
  return PNG.sync.read(r.stdout);
}

/** Pixels shrunk to `w` wide, each the mean of the block it covers, weighted by alpha so a clear edge never darkens. */
export function shrink(p: Pixels, w: number): { width: number; height: number; data: Uint8ClampedArray } {
  const h = Math.max(1, Math.round((p.height * w) / p.width));
  const out = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) {
    const y0 = Math.floor((y * p.height) / h),
      y1 = Math.max(y0 + 1, Math.floor(((y + 1) * p.height) / h));
    for (let x = 0; x < w; x++) {
      const x0 = Math.floor((x * p.width) / w),
        x1 = Math.max(x0 + 1, Math.floor(((x + 1) * p.width) / w));
      let r = 0,
        g = 0,
        b = 0,
        a = 0;
      for (let yy = y0; yy < y1; yy++)
        for (let xx = x0; xx < x1; xx++) {
          const i = (yy * p.width + xx) * 4;
          const al = p.data[i + 3]!;
          r += p.data[i]! * al;
          g += p.data[i + 1]! * al;
          b += p.data[i + 2]! * al;
          a += al;
        }
      const o = (y * w + x) * 4;
      if (a) out.set([r / a, g / a, b / a, a / ((y1 - y0) * (x1 - x0))], o);
    }
  }
  return { width: w, height: h, data: out };
}

/** A picture's thumbnail (PNG, JPEG, WebP…): never wider than it was. */
export async function thumbOf(bytes: Uint8Array): Promise<Uint8Array> {
  const p = await pixelsOf(bytes);
  const s = p.width > THUMB_WIDTH ? shrink(p, THUMB_WIDTH) : { ...p, data: new Uint8ClampedArray(p.data.buffer, p.data.byteOffset, p.data.length) };
  return encodeWebp(s.data, s.width, s.height, THUMB_QUALITY);
}
