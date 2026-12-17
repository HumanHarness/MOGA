// A note's kept frames (ops/registry/note-frames.ts) are named by the note's id: library/examples/<id>.webp, and
// <id>-end.webp for a stretch's last. They go with the note by those names, not by what a copy of the note lists:
// another device may delete the note from a copy saved before the frames were named in it, and the frames, still on
// their way, would stay on every device with no note to show them (formal/note-frames/NoteFrames.tla, FramesBefore.cfg).
import fs from 'node:fs';
import path from 'node:path';

const EXAMPLES = 'library/examples/';
/** The names a note's kept frames take, '' for the frame it was written on and '-end' for a stretch's last. */
export const FRAME_SUFFIXES = ['', '-end'] as const;
export const framesOf = (examplesDir: string, id: string) => FRAME_SUFFIXES.map((s) => path.join(examplesDir, `${id}${s}.webp`));
const FRAME = /^library\/examples\/([^/]+?)(?:-end)?\.webp$/;
const NOTE = /^library\/examples\/([^/]+)\.json$/;

/** After another copy's change is written here (`files`, relative to the project): a note whose file was deleted takes
 * its frames with it, and a frame that came for a note no longer here is dropped. Each removal is a change of this copy,
 * so the room carries it to the others. A frame always comes after its note (the note is saved before its frames are
 * rendered), so a frame with no note beside it is one of a note deleted. */
export function dropFramesOfGoneNotes(dir: string, files: string[]) {
  const ids = new Set<string>();
  for (const f of files) {
    const id = (NOTE.exec(f) ?? FRAME.exec(f))?.[1];
    if (id) ids.add(id);
  }
  for (const id of ids) {
    if (fs.existsSync(path.join(dir, EXAMPLES, `${id}.json`))) continue;
    for (const p of framesOf(path.join(dir, EXAMPLES), id)) fs.rmSync(p, { force: true });
  }
}
