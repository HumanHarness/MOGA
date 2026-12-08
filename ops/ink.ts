// How much of a rendered frame shows something: the share of its pixels unlike its background (the corner pixel), and
// whether they reach the frame's edge. A component's cover is its inkiest frame (coverOf), and scripts/preview-audit.ts
// finds previews that are blank or cut off with it.
import fs from 'node:fs';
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

export type InkBox = { x: number; y: number; w: number; h: number };
/** A decoded picture (PNG.sync.read's answer). */
type Pixels = { width: number; height: number; data: Buffer };

/** Where a rendered frame shows something: the box around its pixels unlike its background (the corner pixel), or
 * null when it shows nothing. */
export function inkBox(p: Pixels): InkBox | null {
  const { width: w, height: h, data } = p;
  const bg = [data[0]!, data[1]!, data[2]!];
  let L = w,
    T = h,
    R = -1,
    B = -1;
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      if (Math.abs(data[i]! - bg[0]!) + Math.abs(data[i + 1]! - bg[1]!) + Math.abs(data[i + 2]! - bg[2]!) <= 24) continue;
      if (x < L) L = x;
      if (x > R) R = x;
      if (y < T) T = y;
      if (y > B) B = y;
    }
  return R < 0 ? null : { x: L, y: T, w: R - L + 1, h: B - T + 1 };
}

/** The part of a `size` frame a cut keeps: `box` grown by a margin on every side (a tenth of its longer side, at least
 * 16 px) and, given an aspect, to that shape, kept inside the frame. */
export function cutRect(size: { width: number; height: number }, box: InkBox, aspect?: number): InkBox {
  const m = Math.max(16, Math.round(Math.max(box.w, box.h) / 10));
  let w = Math.min(size.width, box.w + 2 * m);
  let h = Math.min(size.height, box.h + 2 * m);
  // grown to the shape of the picture it fills (a library card's), so it covers it without cutting what it draws
  if (aspect) {
    if (w / h < aspect) w = Math.min(size.width, Math.round(h * aspect));
    else h = Math.min(size.height, Math.round(w / aspect));
  }
  const x = Math.round(Math.min(size.width - w, Math.max(0, box.x + box.w / 2 - w / 2)));
  const y = Math.round(Math.min(size.height - h, Math.max(0, box.y + box.h / 2 - h / 2)));
  return { x, y, w, h };
}

/** A frame cut to cutRect: a small thing then fills the picture it is shown in. */
export function trimTo(p: Pixels, box: InkBox, aspect?: number): Uint8Array {
  const r = cutRect(p, box, aspect);
  const out = new PNG({ width: r.w, height: r.h });
  PNG.bitblt(p as PNG, out, r.x, r.y, r.w, r.h, 0, 0);
  return new Uint8Array(PNG.sync.write(out));
}

/** The box around what any of these frames of one thing draws (one box for all, so they still line up as it moves);
 * null when none draws anything. */
function unionBox(pngs: Pixels[]): InkBox | null {
  const boxes = pngs.map((p) => inkBox(p)).filter((b): b is InkBox => !!b);
  if (!boxes.length) return null;
  const x = Math.min(...boxes.map((b) => b.x));
  const y = Math.min(...boxes.map((b) => b.y));
  return { x, y, w: Math.max(...boxes.map((b) => b.x + b.w)) - x, h: Math.max(...boxes.map((b) => b.y + b.h)) - y };
}

/** The part of these frames trimStills would keep, or null when it would leave them whole. */
export function trimRect(files: string[], aspect?: number): InkBox | null {
  const pngs = files.map((f) => PNG.sync.read(fs.readFileSync(f)));
  const box = unionBox(pngs);
  return box && cutRect(pngs[0]!, box, aspect);
}

/** Frames of one thing cut in place to what any of them draws (one box for all, so they still line up as it moves);
 * left whole when none draws anything. */
export function trimStills(files: string[], aspect?: number) {
  const pngs = files.map((f) => PNG.sync.read(fs.readFileSync(f)));
  const box = unionBox(pngs);
  if (!box) return;
  files.forEach((f, k) => fs.writeFileSync(f, trimTo(pngs[k]!, box, aspect)));
}
