// paste_elements (docs/decisions/timeline.md §5): a duplicate lands where the last copied element ends; a paste lands
// at a time, also in another composition; copies get new ids and keep their keyframes and their times to each other;
// in a track composition a copy goes on its track, is refused on another element unless overwrite takes it out; one undo.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createContext } from '../ops/context.ts';
import { registry } from '../ops/registry.ts';
import * as history from '../ops/history.ts';
import type { Doc, Layer } from '../core/types.ts';
import { tmpProject } from './helpers.ts';

const ctx = createContext(tmpProject());
const run = (name: string, input: Record<string, unknown>): Promise<any> => registry.run(name, input, ctx);
const meta = { width: 96, height: 64, fps: 10, duration: 20 };
const read = (name: string): Doc => JSON.parse(fs.readFileSync(path.join(ctx.project.dir, 'compositions', name + '.json'), 'utf8'));
const el = (name: string, id: string) => read(name).elements!.find((e) => e.id === id)!;
const clip = (id: string, track: string | undefined, start: number, end: number, more: Partial<Layer> = {}): Layer => ({
  id,
  type: 'shape',
  ...(track ? { track } : {}),
  start,
  end,
  props: { x: 1 },
  ...more,
});
const span = (name: string, id: string) => [el(name, id).start, el(name, id).end];

test('paste_elements in a track composition: duplicate after, paste at a time, refused on another unless overwrite', async () => {
  await run('put_composition', {
    name: 'tc',
    composition: {
      version: 2,
      meta,
      timeline: 'tracks',
      tracks: [{ id: 'v1' }, { id: 'v2' }],
      elements: [clip('a', 'v1', 0, 2, { anim: [{ prop: 'x', at: 0.5, dur: 1, from: 0, to: 10 }] }), clip('b', 'v2', 1, 3), clip('z', 'v1', 8, 12)],
    },
  });
  // ⌘D on a and b: the copies start where b ends (3), keeping a's 1 s lead
  const dup = await run('paste_elements', { composition: 'tc', elements: ['a', 'b'] });
  assert.deepEqual(
    dup.elements.map((x: any) => x.element),
    ['a-2', 'b-2'],
  );
  assert.deepEqual(span('tc', 'a-2'), [3, 5]);
  assert.deepEqual(span('tc', 'b-2'), [4, 6]);
  assert.equal(el('tc', 'b-2').track, 'v2');
  assert.deepEqual(el('tc', 'a-2').anim, el('tc', 'a').anim, 'keyframes are element-local: they come along as they are');

  // pasted at 7 s on v1: lands on z
  await assert.rejects(run('paste_elements', { composition: 'tc', elements: ['a'], at: 7 }), /overlaps/);
  const over = await run('paste_elements', { composition: 'tc', elements: ['a'], at: 9, overwrite: true });
  assert.deepEqual(span('tc', 'a-3'), [9, 11]);
  assert.deepEqual(span('tc', 'z'), [8, 9], 'z is cut in two around the copy');
  assert.deepEqual(span('tc', 'z-2'), [11, 12]);
  assert.deepEqual(over.moved.map((x: any) => x.element).sort(), ['z', 'z-2']);

  // free (as the Studio pastes): a at 6.5 s lands on z, so goes up to v2, free there; b at 0 lands on b, and no track
  // above is free, so a new one on top takes it
  await run('paste_elements', { composition: 'tc', elements: ['a'], at: 6.5, free: true });
  assert.equal(el('tc', 'a-4').track, 'v2');
  await run('paste_elements', { composition: 'tc', elements: ['b'], at: 0, free: true });
  assert.equal(el('tc', 'b-3').track, 'v3');
  assert.deepEqual(
    read('tc').tracks!.map((t) => t.id),
    ['v1', 'v2', 'v3'],
  );
  assert.deepEqual(span('tc', 'z'), [8, 9], 'nothing covered');
  await run('undo', {});
  await run('undo', {});

  // onto another track, and one undo takes the paste back
  await run('paste_elements', { composition: 'tc', elements: ['b'], at: 14, track: 'v1' });
  assert.equal(el('tc', 'b-3').track, 'v1');
  await run('undo', {});
  assert.equal(
    read('tc').elements!.some((e) => e.id === 'b-3'),
    false,
  );

  await run('set_track', { composition: 'tc', tracks: ['v2'], locked: true });
  await assert.rejects(run('paste_elements', { composition: 'tc', elements: ['b'], at: 15 }), /locked/);
});

test('paste_elements into a layer composition: from another composition, on top, no track; refused on track options', async () => {
  await run('put_composition', { name: 'lc', composition: { version: 2, meta, elements: [clip('p', undefined, 0, 4)] } });
  const r = await run('paste_elements', { composition: 'lc', from: 'tc', elements: ['a'], at: 1 });
  assert.equal(r.elements[0].element, 'a');
  const doc = read('lc');
  assert.deepEqual(
    doc.elements!.map((e) => e.id),
    ['p', 'a'],
  );
  assert.equal(doc.elements![1]!.track, undefined);
  assert.deepEqual(span('lc', 'a'), [1, 3]);
  // the same in place: a duplicate draws just above
  await run('paste_elements', { composition: 'lc', elements: ['p'] });
  assert.deepEqual(
    read('lc').elements!.map((e) => e.id),
    ['p', 'p-2', 'a'],
  );
  await assert.rejects(run('paste_elements', { composition: 'lc', elements: ['p'], overwrite: true }), /track compositions/);
  // from a layer composition into a track composition: a track must be given
  await run('set_track', { composition: 'tc', tracks: ['v2'], locked: false });
  await assert.rejects(run('paste_elements', { composition: 'tc', from: 'lc', elements: ['p'], at: 16 }), /give track/);
  await run('paste_elements', { composition: 'tc', from: 'lc', elements: ['p'], at: 16, track: 'v2' });
  assert.equal(el('tc', 'p').track, 'v2');
});

test('paste_elements after cut (from_version) pastes on top with keyframes and supports multiple pastes', async () => {
  await run('put_composition', {
    name: 'cut_lc',
    composition: {
      version: 2,
      meta,
      elements: [
        clip('bg', undefined, 0, 10),
        clip('hero', undefined, 1, 4, { anim: [{ prop: 'x', at: 0, dur: 2, from: 0, to: 100, ease: 'linear' }] }),
        clip('fg', undefined, 0, 10),
      ],
    },
  });
  await run('delete_elements', { composition: 'cut_lc', elements: ['hero'] });
  const delCommit = history.head(ctx.project)!.id;
  assert.deepEqual(
    read('cut_lc').elements!.map((e) => e.id),
    ['bg', 'fg'],
  );
  // Pasting the cut layer places it on top (after fg), keeping original id & keyframes
  const first = await run('paste_elements', { composition: 'cut_lc', from: 'cut_lc', from_version: `${delCommit}^`, elements: ['hero'], at: 5 });
  assert.deepEqual(first.elements, [{ element: 'hero', start: 5, end: 8 }]);
  assert.deepEqual(
    read('cut_lc').elements!.map((e) => e.id),
    ['bg', 'fg', 'hero'],
  );
  assert.deepEqual(el('cut_lc', 'hero').anim, [{ prop: 'x', at: 0, dur: 2, from: 0, to: 100, ease: 'linear' }]);
  // Pasting a second time still works and allocates a free id
  const second = await run('paste_elements', { composition: 'cut_lc', from: 'cut_lc', from_version: `${delCommit}^`, elements: ['hero'], at: 9 });
  assert.deepEqual(second.elements, [{ element: 'hero-2', start: 9, end: 12 }]);
});
