// ops/sheet.ts's lookSheet and contactSheet in the tab (DP9): the same tiles, bands and labels, drawn on a canvas
// where the desktop asks ffmpeg, so an agent looking at several times sees on the web what it sees on the desktop.
import fs from 'node:fs';
import path from 'node:path';
import { Buffer } from 'buffer';
import { ANNOTATION } from '../../core/labels.ts';

type Still = { frame: number; t: number; file: string; label?: string; region?: { x: number; y: number; w: number; h: number } };
/** ffmpeg's colours: the band and padding (#1c1b1f), the band's words (#e6e1e5). */
const GROUND = '#1c1b1f';
const WORDS = '#e6e1e5';
const caption = (f: Still) => `${f.label ? f.label + '  ' : ''}${f.t.toFixed(2)}s  f${f.frame}`;
const even = (n: number) => Math.max(2, Math.floor(n / 2) * 2);

const decode = (files: Still[]) => Promise.all(files.map((f) => createImageBitmap(new Blob([fs.readFileSync(f.file)]))));

/** `through` runs the write: a job's own, which then knows the file as its output (web/src/background-save.ts). */
async function write(c: OffscreenCanvas, out: string, through: (run: () => void) => void = (run) => run()): Promise<string> {
  const type = out.endsWith('.png') ? 'image/png' : out.endsWith('.webp') ? 'image/webp' : 'image/jpeg';
  // -q:v 4 on the desktop is about this quality
  const blob = await c.convertToBlob({ type, quality: 0.85 });
  const bytes = Buffer.from(await blob.arrayBuffer());
  through(() => {
    fs.mkdirSync(path.dirname(out), { recursive: true });
    fs.writeFileSync(out, bytes);
  });
  return out;
}

/** What `look` returns: as ops/render.ts lookSheet, frames tiled cols × rows into one image whose longer side is
 * maxEdge, each with a band under it naming its time and frame; one frame alone is that frame scaled, with no band. */
export async function lookSheet(files: Still[], out: string, o: { cols: number; rows: number; maxEdge: number }): Promise<string> {
  const pics = await decode(files);
  try {
    const one = files.length === 1;
    const cols = one ? 1 : o.cols,
      rows = one ? 1 : o.rows;
    const { width: w, height: h } = pics[0];
    const band = one ? 0 : 0.14;
    const gap = one ? 0 : 4;
    const cw = even((o.maxEdge - gap * Math.max(cols - 1, rows - 1)) / Math.max(cols, ((rows * h) / w) * (1 + band)));
    const ch = even((cw * h) / w);
    const bh = one ? 0 : even(Math.max(20, ch * band));
    const c = new OffscreenCanvas(cols * cw + (cols - 1) * gap, rows * (ch + bh) + (rows - 1) * gap);
    const g = c.getContext('2d')!;
    g.fillStyle = GROUND;
    g.fillRect(0, 0, c.width, c.height);
    g.font = `${Math.round(bh * 0.55)}px sans-serif`;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    pics.forEach((p, k) => {
      const x = (k % cols) * (cw + gap),
        y = Math.floor(k / cols) * (ch + bh + gap);
      g.drawImage(p, x, y, cw, ch);
      // a circled part, as ffmpeg's drawbox draws it on the desktop: an edge about 3 px in the tile
      const r = files[k].region;
      if (r) {
        const k2 = cw / p.width;
        g.strokeStyle = ANNOTATION;
        g.lineWidth = 3;
        g.strokeRect(x + r.x * k2 + 1.5, y + r.y * (ch / p.height) + 1.5, r.w * k2 - 3, r.h * (ch / p.height) - 3);
      }
      if (!bh) return;
      g.fillStyle = WORDS;
      g.fillText(caption(files[k]), x + cw / 2, y + ch + bh / 2);
    });
    return await write(c, out);
  } finally {
    pics.forEach((p) => p.close());
  }
}

/** As ops/render.ts contactSheet: stills 480 px wide, cols across, each labelled at its top left with its time and frame
 * on a dark box; the cells left over are grey. */
export async function contactSheet(files: Still[], out: string, cols = 4, through?: (run: () => void) => void): Promise<string> {
  const pics = await decode(files);
  try {
    const tw = 480,
      th = Math.round((tw * pics[0].height) / pics[0].width);
    const rows = Math.ceil(files.length / cols);
    const c = new OffscreenCanvas(cols * tw, rows * th);
    const g = c.getContext('2d')!;
    g.fillStyle = 'gray';
    g.fillRect(0, 0, c.width, c.height);
    g.font = '22px sans-serif';
    g.textBaseline = 'top';
    pics.forEach((p, k) => {
      const x = (k % cols) * tw,
        y = Math.floor(k / cols) * th;
      g.drawImage(p, x, y, tw, Math.round((tw * p.height) / p.width));
      const text = caption(files[k]);
      const m = g.measureText(text);
      g.fillStyle = 'rgba(0, 0, 0, 0.55)';
      g.fillRect(x + 4, y + 4, m.width + 12, 22 + 12);
      g.fillStyle = 'white';
      g.fillText(text, x + 10, y + 10);
    });
    return await write(c, out, through);
  } finally {
    pics.forEach((p) => p.close());
  }
}
