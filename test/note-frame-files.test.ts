// A note's kept frames go with the note by their names (ops/note-frame-files.ts): deleting a copy of the note that does
// not name them yet, here or on another device, leaves no frame behind (formal/note-frames/NoteFrames.tla).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { dropFramesOfGoneNotes } from '../ops/note-frame-files.ts';
import { Library } from '../ops/library.ts';
import { createContext } from '../ops/context.ts';
import { registry } from '../ops/registry.ts';
import { tmpProject } from './helpers.ts';

const frames = (dir: string, id: string) => ['', '-end'].map((s) => path.join(dir, 'library/examples', `${id}${s}.webp`));
const put = (files: string[]) => files.forEach((f) => (fs.mkdirSync(path.dirname(f), { recursive: true }), fs.writeFileSync(f, 'RIFF')));

test('deleting a note takes its frames, also when this copy of it does not name them yet', async () => {
  const ctx = createContext(tmpProject());
  const note: any = await registry.run('add_note', { composition: 'teaser', t: 1, text: '太暗' }, ctx);
  const files = frames(ctx.project.dir, note.id);
  put(files); // the frames came from the device that wrote the note, before the note naming them did
  assert.equal(new Library(ctx.project).example(note.id).still, undefined);
  new Library(ctx.project).remove(note.id);
  assert.deepEqual(
    files.filter((f) => fs.existsSync(f)),
    [],
  );
});

test("another copy's change: a deleted note's frames go, a frame for a note not here is dropped, others stay", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'note-frames-'));
  const ex = path.join(dir, 'library/examples');
  put([...frames(dir, 'gone'), ...frames(dir, 'late'), ...frames(dir, 'kept')]);
  fs.writeFileSync(path.join(ex, 'kept.json'), '{}');
  dropFramesOfGoneNotes(dir, ['library/examples/gone.json', 'library/examples/late-end.webp', 'library/examples/kept.webp', 'library/examples/kept.json']);
  assert.deepEqual(fs.readdirSync(ex).sort(), ['kept-end.webp', 'kept.json', 'kept.webp']);
});
