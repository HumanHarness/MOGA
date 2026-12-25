// A note asked to keep its frame (frame: true, as the Studio asks) keeps it (ops/registry/note-frames.ts): rendered just
// after the note is saved, given to every reader (list_notes, the Studio's agent), shown by look, and gone with the note.
import { after } from 'node:test';
import { test } from './slow-test.ts';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { clipsSettled, registry } from '../ops/registry.ts';
import { createContext } from '../ops/context.ts';
import { Library } from '../ops/library.ts';
import { filmProject } from './helpers.ts';

const ctx = createContext(filmProject());
const run = (name: string, input: Record<string, unknown>): Promise<any> => registry.run(name, input, ctx);
after(() => ctx.renderer.close());
const listed = async (id: string) => (await run('list_notes', { composition: 'teaser' })).find((x: any) => x.id === id);

test('a note keeps its frame, a stretch its first and last, and loses them with the note', async () => {
  const one = await run('add_note', {
    composition: 'teaser',
    t: 6.2,
    element: 'cta',
    region: { x: 760, y: 620, w: 400, h: 160 },
    text: '按钮太晃',
    frame: true,
  });
  const span = await run('add_note', { composition: 'teaser', t: 4, to: 6, text: '进场太慢', frame: true });
  assert.equal(one.frames, undefined, 'saving a note does not wait for its frame');
  await clipsSettled();
  const [a, b] = [await listed(one.id), await listed(span.id)];
  assert.deepEqual(a.frames, [`library/examples/${one.id}.webp`]);
  assert.deepEqual(b.frames, [`library/examples/${span.id}.webp`, `library/examples/${span.id}-end.webp`]);
  for (const f of [...a.frames, ...b.frames]) assert.ok(fs.statSync(path.join(ctx.project.dir, f)).size > 0, f);

  // the agent is told where the frame is and how to see it
  const [mention] = (await run('prompt_preview', { composition: 'teaser', refs: [{ kind: 'note', composition: 'teaser', id: one.id }] })).refs;
  assert.match(mention, new RegExp(`<mention kind="note" id="${one.id}"[^>]* picture="library/examples/${one.id}.webp"`));
  const seen = await run('look', { example: one.id });
  assert.equal(seen.frames.length, 1);
  assert.equal(seen.frames[0].t, 6.2);

  new Library(ctx.project).remove(span.id);
  for (const f of b.frames) assert.equal(fs.existsSync(path.join(ctx.project.dir, f)), false, f);
});
