// A note keeps a picture of the frame it was written on (a stretch: its first and last frame), so its thread still
// shows what was meant after the video changed, and an agent reading it later sees what the person saw. Kept with the
// note as a mark keeps its judged frame (library/examples/<id>.webp, <id>-end.webp), not in the library's media, and
// gone with it. A WebP at QUALITY is about a seventeenth of the PNG the render gives (160 KB for a 1080p frame, not
// 2.7 MB), and every note a person writes keeps one. The circled region stays the note's data, drawn over the picture where it is shown, as for a mark.
import fs from 'node:fs';
import path from 'node:path';
import { PNG } from 'pngjs';
import { stillOf } from '../media-read.ts';
import { encodeWebp } from '../webp.ts';
import type { Context } from '../context.ts';
import { Library, type Example } from '../library.ts';
import { operation } from '../operation.ts';
import { relPath } from '../rel.ts';
import { keeping } from './background.ts';

/** libwebp's quality: small text and thin edges in the frame stay readable at full size. */
const QUALITY = 85;

/** The rendered PNG (or, if the renderer gave another format, the picture read as one) as a WebP. */
async function webpOf(file: string): Promise<Uint8Array> {
  const bytes = fs.readFileSync(file);
  const png = PNG.sync.read(bytes[0] === 0x89 && bytes[1] === 0x50 ? bytes : Buffer.from(await stillOf({ bytes }, { format: 'png' })));
  return encodeWebp(new Uint8ClampedArray(png.data.buffer, png.data.byteOffset, png.data.length), png.width, png.height, QUALITY);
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
