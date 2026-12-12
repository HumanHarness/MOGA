// New elements from the timeline's ＋ (docs/decisions/timeline.md §7.3): add_elements puts a text, shape, adjustment or
// an empty composition (made for it, nested) at the playhead, 3 s; in a track composition on the given track, up to the
// nearest free one when it is taken, a new one on top when none is; in a layer composition just above the given row.
// One change, one undo.
import { test } from 'node:test';
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { createContext } from '../ops/context.ts';
import { registry } from '../ops/registry.ts';
import type { Doc, Layer } from '../core/types.ts';
import { tmpProject } from './helpers.ts';

const ctx = createContext(tmpProject());
const run = (name: string, input: Record<string, unknown>): Promise<any> => registry.run(name, input, ctx);
const meta = { width: 96, height: 64, fps: 10, duration: 10 };
const doc = (name: string): Doc => ctx.project.get('compositions', name) as Doc;
const el = (name: string, id: string) => doc(name).elements!.find((e) => e.id === id);
const shape = (id: string, track: string | undefined, start: number, end: number): Layer => ({
  id,
  type: 'shape',
  ...(track ? { track } : {}),
  start,
  end,
  props: { x: 1 },
});

test('add_elements in a track composition: on the track, up to a free one, a new one on top; one undo', async () => {
  await run('put_composition', {
    name: 'tc',
    composition: { version: 2, meta, timeline: 'tracks', tracks: [{ id: 'v1' }, { id: 'v2' }], elements: [shape('a', 'v1', 0, 4), shape('b', 'v2', 2, 6)] },
  });
  // v1 is free from 4 s: the text goes there
  const r = await run('add_elements', { composition: 'tc', items: [{ kind: 'text' }], start: 4, track: 'v1', text: '标题' });
  assert.deepEqual(r.elements, [{ element: 'text', start: 4, end: 7 }]);
  assert.equal(el('tc', 'text')!.track, 'v1');
  assert.equal(el('tc', 'text')!.props!.text, '标题');
  // at 1 s v1 is taken, v2 is free until 2 s only: the shape goes onto a new track on top
  const s = await run('add_elements', { composition: 'tc', items: [{ kind: 'shape' }], start: 1, track: 'v1' });
  assert.deepEqual(s.tracks, ['v3']);
  assert.equal(el('tc', 'shape')!.track, 'v3');
  await run('undo', {});
  assert.equal(el('tc', 'shape'), undefined);
  assert.deepEqual(
    doc('tc').tracks!.map((t) => t.id),
    ['v1', 'v2'],
  );
  // an empty composition: made, as long as the element, and nested
  const n = await run('add_elements', { composition: 'tc', items: [{ kind: 'composition' }], start: 7, end: 9 });
  assert.deepEqual(n.compositions, ['tc-part']);
  assert.equal(el('tc', 'composition')!.props!.composition, 'tc-part');
  assert.equal(doc('tc-part').meta!.duration, 2);
  assert.equal(el('tc', 'composition')!.track, 'v2');
  // one undo takes back both the element and the composition made for it
  await run('undo', {});
  assert.equal(el('tc', 'composition'), undefined);
  assert.equal(ctx.project.list('compositions').includes('tc-part'), false);
  await assert.rejects(run('add_elements', { composition: 'tc', items: [{ kind: 'text' }], start: 0, row: 'a' }), /row is for layer compositions/);
});

test('add_elements in a layer composition: just above the row, else on top; ids not taken', async () => {
  await run('put_composition', { name: 'lc', composition: { version: 2, meta, elements: [shape('a', undefined, 0, 4), shape('b', undefined, 0, 4)] } });
  await run('add_elements', { composition: 'lc', items: [{ kind: 'adjustment' }, { kind: 'text' }], start: 1, row: 'a' });
  assert.deepEqual(
    doc('lc').elements!.map((e) => e.id),
    ['a', 'adjustment', 'text', 'b'],
  );
  await run('add_elements', { composition: 'lc', items: [{ kind: 'text' }], start: 0 });
  assert.deepEqual(
    doc('lc').elements!.map((e) => e.id),
    ['a', 'adjustment', 'text', 'b', 'text-2'],
  );
  await assert.rejects(run('add_elements', { composition: 'lc', items: [{ kind: 'text' }], start: 0, track: 'v1' }), /track is for track compositions/);
});

test('add_elements from the library: media fitted and of their own length, a composition of its own, after one another or stacked', async () => {
  const dir = ctx.project.dir;
  fs.mkdirSync(path.join(dir, 'media'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'media', 'pic.svg'), '<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"/>');
  fs.mkdirSync(path.join(dir, 'library'), { recursive: true });
  fs.writeFileSync(
    path.join(dir, 'library', 'media.json'),
    JSON.stringify({ pic: { path: 'media/pic.svg', bytes: 1, hash: 'a' }, song: { path: 'media/song.wav', bytes: 1, hash: 'b' } }),
  );
  await run('put_composition', { name: 'clip2', composition: { version: 2, meta: { ...meta, duration: 2 }, elements: [shape('x', undefined, 0, 2)] } });
  await run('put_composition', { name: 'drop', composition: { version: 2, meta, timeline: 'tracks', tracks: [{ id: 'v1' }], elements: [] } });
  const r = await run('add_elements', { composition: 'drop', items: [{ media: 'pic' }, { composition: 'clip2' }, { media: 'song' }], start: 1 });
  // end to end: the picture 3 s, the composition its own 2 s, the sound (not measured) 3 s
  assert.deepEqual(r.elements, [
    { element: 'pic', start: 1, end: 4 },
    { element: 'clip2', start: 4, end: 6 },
    { element: 'song', start: 6, end: 9 },
  ]);
  assert.deepEqual(el('drop', 'pic')!.props, { src: 'media:pic', x: 48, y: 32, w: 96, h: 64 });
  assert.equal(el('drop', 'song')!.type, 'audio');
  assert.equal(el('drop', 'clip2')!.props!.composition, 'clip2');
  await run('undo', {});
  // stacked: all at the drop time, each up to a track of its own
  const s = await run('add_elements', { composition: 'drop', items: [{ media: 'pic' }, { media: 'pic' }], start: 0, layout: 'stack' });
  assert.deepEqual(
    s.elements.map((e: { element: string }) => e.element),
    ['pic', 'pic-2'],
  );
  assert.notEqual(el('drop', 'pic')!.track, el('drop', 'pic-2')!.track);
  await assert.rejects(run('add_elements', { composition: 'drop', items: [{ media: 'nope' }], start: 0 }), /no media "nope"/);
  await assert.rejects(run('add_elements', { composition: 'drop', items: [{ composition: 'drop' }], start: 0 }), /cannot show itself/);
});
