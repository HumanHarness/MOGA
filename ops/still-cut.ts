// Parts of a frame's still, each cut out and drawn at the size it is shown: the feedback toolbar's cards
// (studio/features/nearby.tsx) show each element this way. Each card used to show the whole still, moved and scaled so
// its element filled it: scaled up to three times, every card was a picture three times the frame's size (5760 × 3240
// for 1080p, 75 MB once drawn), and a row of them ran an iPad's tab out of memory. A cut is the card's own pixels.
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { PNG } from 'pngjs';

/** A part of the frame (its pixels: x, y, w, h, which may reach past its edges) and the size to draw it at. */
export type Cut = { x: number; y: number; w: number; h: number; width: number; height: number };

/** The largest a cut is drawn, each way. */
export const MAX_CUT = 1024;

/** The part `c` of `src` drawn at c.width × c.height, each pixel the bilinear mean of those around where it falls; what
 * lies past the frame's edges is clear. */
export function cutPixels(src: { width: number; height: number; data: Uint8Array }, c: Cut): PNG {
  const W = Math.max(1, Math.min(MAX_CUT, Math.round(c.width)));
  const H = Math.max(1, Math.min(MAX_CUT, Math.round(c.height)));
  const out = new PNG({ width: W, height: H });
  const sx = c.w / W;
  const sy = c.h / H;
  // shrunk more than twice, a pixel is the mean of the block it covers, so fine lines do not shimmer away
  const box = sx > 2 || sy > 2;
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const o = (y * W + x) * 4;
      if (box) {
        const x0 = Math.floor(c.x + x * sx),
          x1 = Math.max(x0 + 1, Math.floor(c.x + (x + 1) * sx));
        const y0 = Math.floor(c.y + y * sy),
          y1 = Math.max(y0 + 1, Math.floor(c.y + (y + 1) * sy));
        let r = 0,
          g = 0,
          b = 0,
          a = 0,
          n = 0;
        for (let yy = Math.max(0, y0); yy < Math.min(src.height, y1); yy++)
          for (let xx = Math.max(0, x0); xx < Math.min(src.width, x1); xx++) {
            const i = (yy * src.width + xx) * 4;
            const al = src.data[i + 3]!;
            r += src.data[i]! * al;
            g += src.data[i + 1]! * al;
            b += src.data[i + 2]! * al;
            a += al;
            n++;
          }
        const all = (x1 - x0) * (y1 - y0);
        if (a) out.data.set([r / a, g / a, b / a, (a / all) | 0], o);
        else if (n) out.data[o + 3] = 0;
        continue;
      }
      const fx = c.x + (x + 0.5) * sx - 0.5;
      const fy = c.y + (y + 0.5) * sy - 0.5;
      const x0 = Math.floor(fx),
        y0 = Math.floor(fy);
      const dx = fx - x0,
        dy = fy - y0;
      let r = 0,
        g = 0,
        b = 0,
        a = 0;
      for (const [xx, yy, k] of [
        [x0, y0, (1 - dx) * (1 - dy)],
        [x0 + 1, y0, dx * (1 - dy)],
        [x0, y0 + 1, (1 - dx) * dy],
        [x0 + 1, y0 + 1, dx * dy],
      ] as const) {
        if (xx < 0 || yy < 0 || xx >= src.width || yy >= src.height || !k) continue;
        const i = (yy * src.width + xx) * 4;
        const al = src.data[i + 3]! * k;
        r += src.data[i]! * al;
        g += src.data[i + 1]! * al;
        b += src.data[i + 2]! * al;
        a += al;
      }
      if (a) out.data.set([r / a, g / a, b / a, Math.round(a)], o);
    }
  return out;
}

/** Cuts `cuts` out of the PNG `file` (an absolute path), each written once beside it under cuts/, named by the still and
 * the cut, so asking again reads what is there. Returns their absolute paths, in order. The cuts are in the pixels of a
 * frame `of` wide (the composition's: a still may be drawn smaller), else in the still's own. */
export function cutStill(file: string, cuts: Cut[], of?: number): string[] {
  const dir = path.join(path.dirname(file), 'cuts');
  const stem = path.basename(file, path.extname(file));
  const stamp = fs.statSync(file).mtimeMs;
  let src: PNG | null = null;
  return cuts.map((c) => {
    const key = createHash('sha1')
      .update(JSON.stringify([stamp, of ?? 0, c.x, c.y, c.w, c.h, Math.round(c.width), Math.round(c.height)]))
      .digest('hex')
      .slice(0, 12);
    const out = path.join(dir, `${stem}-${key}.png`);
    if (!fs.existsSync(out)) {
      src ??= PNG.sync.read(fs.readFileSync(file));
      fs.mkdirSync(dir, { recursive: true });
      const k = of ? src.width / of : 1;
      fs.writeFileSync(out, PNG.sync.write(cutPixels(src, { ...c, x: c.x * k, y: c.y * k, w: c.w * k, h: c.h * k })));
    }
    return out;
  });
}
