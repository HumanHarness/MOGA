// How much of a rendered frame shows something: the share of its pixels unlike its background (the corner pixel), and
// whether they reach the frame's edge. A component's cover is its inkiest frame (coverOf), and scripts/preview-audit.ts
// finds previews that are blank or cut off with it.
import { PNG } from 'pngjs';

export type Ink = { ink: number; edge: boolean };

export function inkOf(png: Uint8Array | PNG): Ink & { png: PNG } {
  const p = png instanceof PNG ? png : PNG.sync.read(Buffer.from(png));
  const { width: w, height: h, data } = p;
  const bg = [data[0]!, data[1]!, data[2]!];
  let n = 0,
    edge = 0;
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      if (Math.abs(data[i]! - bg[0]!) + Math.abs(data[i + 1]! - bg[1]!) + Math.abs(data[i + 2]! - bg[2]!) <= 24) continue;
      n++;
      if (x < 2 || y < 2 || x >= w - 2 || y >= h - 2) edge++;
    }
  // a few stray pixels on the border are antialiasing, not a cut
  return { ink: n / (w * h), edge: edge > (w + h) * 0.02, png: p };
}
