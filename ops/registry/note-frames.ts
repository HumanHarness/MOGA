// A note keeps a picture of the frame it was written on (a stretch: its first and last frame), so its thread still
// shows what was meant after the video changed, and an agent reading it later sees what the person saw. Kept with the
// note as a mark keeps its judged frame (library/examples/<id>.webp, <id>-end.webp), not in the library's media, and
// gone with it. The WebP is lossless: the frame is what a person judged, colours included, and a lossy one shifts them
// (at quality 85, by up to 50 levels a channel at a saturated edge); it is still about half the PNG the render gives
// (0.9–1.6 MB for a 1080p frame of the demo, not 1.6–2.6 MB). The circled region stays the note's data, drawn over the
// picture where it is shown, as for a mark.
import fs from 'node:fs';
import path from 'node:path';
import { PNG } from 'pngjs';
import { stillOf } from '../media-read.ts';
import { encodeWebpLossless } from '../webp.ts';
import type { Context } from '../context.ts';
import { Library, type Example } from '../library.ts';
import { operation } from '../operation.ts';
import { relPath } from '../rel.ts';
import { keeping } from './background.ts';

/** The rendered PNG (or, if the renderer gave another format, the picture read as one) as a lossless WebP. */
async function webpOf(file: string): Promise<Uint8Array> {
  const bytes = fs.readFileSync(file);
  const png = PNG.sync.read(bytes[0] === 0x89 && bytes[1] === 0x50 ? bytes : Buffer.from(await stillOf({ bytes }, { format: 'png' })));
  return encodeWebpLossless(new Uint8ClampedArray(png.data.buffer, png.data.byteOffset, png.data.length), png.width, png.height);
}

/** Renders the note's frame (and a stretch's last) after it is saved, and adds them to the note if it is still there. */
export function keepNoteFrames(ctx: Context, e: Example) {
  if (!e.composition) return;
  const ts = e.to !== undefined && e.from !== undefined ? [e.from, e.to] : [e.t ?? 0];
  keeping(`keeping the frame of note ${e.id}`, async () => {
    // the still operation draws a composition as the preview does, TSX included, on the desktop and in the tab
    const got = (await operation('still').run(ctx, { composition: e.composition, t: ts }, undefined)) as { file: string }[];
    const lib = new Library(ctx.project);
    const outs = await Promise.all(
      got.map(async (f, k) => {
        const out = lib.framePath(e.id, k === 0 ? '' : '-end');
        fs.mkdirSync(path.dirname(out), { recursive: true });
        fs.writeFileSync(out, await webpOf(path.isAbsolute(f.file) ? f.file : path.join(ctx.project.dir, f.file)));
        return out;
      }),
    );
    let now: Example;
    try {
      now = lib.example(e.id);
    } catch {
      // deleted meanwhile: nothing to keep
      for (const f of outs) fs.rmSync(f, { force: true });
      return;
    }
    const [still, end] = outs.map((f) => relPath(ctx.project.dir, f));
    lib.save({ ...now, still, ...(end ? { stillEnd: end } : {}) });
    ctx.onChange?.({ op: 'add_note', input: { id: e.id, frames: true } });
  });
}
