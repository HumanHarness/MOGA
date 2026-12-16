// A note keeps a picture of the frame it was written on (a stretch: its first and last frame), so its thread still
// shows what was meant after the video changed, and an agent reading it later sees what the person saw. Kept with the
// note as a mark keeps its judged frame (library/examples/<id>.png, <id>-end.png), not in the library's media, and gone
// with it. The circled region stays the note's data, drawn over the picture where it is shown, as for a mark.
import fs from 'node:fs';
import path from 'node:path';
import type { Context } from '../context.ts';
import { Library, type Example } from '../library.ts';
import { operation } from '../operation.ts';
import { relPath } from '../rel.ts';
import { keeping } from './background.ts';

/** Renders the note's frame (and a stretch's last) after it is saved, and adds them to the note if it is still there. */
export function keepNoteFrames(ctx: Context, e: Example) {
  if (!e.composition) return;
  const ts = e.to !== undefined && e.from !== undefined ? [e.from, e.to] : [e.t ?? 0];
  keeping(`keeping the frame of note ${e.id}`, async () => {
    // the still operation draws a composition as the preview does, TSX included, on the desktop and in the tab
    const got = (await operation('still').run(ctx, { composition: e.composition, t: ts }, undefined)) as { file: string }[];
    const lib = new Library(ctx.project);
    const outs = got.map((f, k) => {
      const out = lib.stillPath(e.id, k === 0 ? '' : '-end');
      fs.mkdirSync(path.dirname(out), { recursive: true });
      fs.copyFileSync(path.isAbsolute(f.file) ? f.file : path.join(ctx.project.dir, f.file), out);
      return out;
    });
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
