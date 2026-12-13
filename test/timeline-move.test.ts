// move_elements (docs/decisions/timeline.md §5): elements dragged along the timeline by whole frames, their keyframes
// with them (so each frame shows what the frame that much earlier did), and in a track composition onto another track.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createContext } from '../ops/context.ts';
import { registry } from '../ops/registry.ts';
import * as history from '../ops/history.ts';
import { MG } from '../ops/project.ts';
import type { Doc, Layer } from '../core/types.ts';
import { tmpProject } from './helpers.ts';

const ctx = createContext(tmpProject());
const run = (name: string, input: Record<string, unknown>): Promise<any> => registry.run(name, input, ctx);
const meta = { width: 96, height: 64, fps: 10, duration: 10 };
const put = (name: string, composition: Doc) => run('put_composition', { name, composition });
const doc = (name: string): Doc => ctx.project.get('compositions', name) as Doc;
const el = (name: string, id: string): Layer => MG.findElement(doc(name), id)!.el;
const shape = (id: string, track: string | undefined, start: number, end: number, more: Partial<Layer> = {}): Layer => ({
  id,
  type: 'shape',
  ...(track ? { track } : {}),
  start,
  end,
  props: { x: 1 },
  ...more,
});

test('move_elements: by whole frames, several at once, keyframes along; one change, one undo', async () => {
  await put('lay', {
    version: 2,
    meta,
    elements: [shape('a', undefined, 1, 3, { anim: [{ prop: 'x', at: 0.5, from: 0, to: 10, ease: 'linear', dur: 1 }] }), shape('b', undefined, 2, 4)],
  });
  const r = await run('move_elements', { composition: 'lay', elements: ['a', 'b'], by: 5 });
  assert.deepEqual(r.elements, [
    { element: 'a', start: 1.5, end: 3.5 },
    { element: 'b', start: 2.5, end: 4.5 },
  ]);
  // keyframes are from the element's start, so they move with it
  assert.equal(el('lay', 'a').anim![0]!.at, 0.5);
  await run('undo', {});
  assert.equal(el('lay', 'a').start, 1);
  assert.equal(el('lay', 'b').start, 2);
  await assert.rejects(run('move_elements', { composition: 'lay', elements: ['a'], by: -11 }), /before the composition/);
  await assert.rejects(run('move_elements', { composition: 'lay', elements: ['a'], by: 1, track: 'v1' }), /track is for track compositions/);
});

test('move_elements in a track composition: onto another track; refused into another element, on or onto a locked track, on a stale base', async () => {
  await put('reel', {
    version: 2,
    meta,
    timeline: 'tracks',
    tracks: [{ id: 'v1' }, { id: 'v2' }, { id: 'v3', locked: true }],
    elements: [shape('a', 'v1', 0, 2), shape('b', 'v1', 3, 5), shape('c', 'v2', 0, 2), shape('k', 'v3', 0, 1)],
  });
  // onto v2 where it is, it would cover c
  await assert.rejects(run('move_elements', { composition: 'reel', elements: ['a'], by: 0, track: 'v2' }), /move them less/);
  const r = await run('move_elements', { composition: 'reel', elements: ['a'], by: 25, track: 'v2' });
  assert.deepEqual(r.elements, [{ element: 'a', start: 2.5, end: 4.5 }]);
  assert.equal(el('reel', 'a').track, 'v2');
  await assert.rejects(run('move_elements', { composition: 'reel', elements: ['b'], by: -20, track: 'v2' }), /move them less/);
  await assert.rejects(run('move_elements', { composition: 'reel', elements: ['k'], by: 10 }), /locked/);
  await assert.rejects(run('move_elements', { composition: 'reel', elements: ['b'], by: 10, track: 'v3' }), /locked/);
  await assert.rejects(run('move_elements', { composition: 'reel', elements: ['b'], by: 10, track: 'nope' }), /no track "nope"/);
  const base = history.head(ctx.project)!.id;
  await run('move_elements', { composition: 'reel', elements: ['b'], by: 10 });
  await assert.rejects(run('move_elements', { composition: 'reel', elements: ['b'], by: 5, base }), /changed since/);
  assert.equal((await run('move_elements', { composition: 'reel', elements: ['c'], by: 5, base })).elements[0].start, 0.5);
});

test('move_elements row in a layer composition: into the row of another, above it moved up, below it moved down; one undo', async () => {
  await put('rows', {
    version: 2,
    meta,
    elements: [shape('a', undefined, 0, 2), shape('b', undefined, 0, 2), shape('c', undefined, 0, 2), shape('d', undefined, 0, 2)],
  });
  const order = () =>
    doc('rows')
      .elements!.map((e) => e.id)
      .join('');
  // d is the top row: a moved up into it is drawn over d, and by a frame later too
  await run('move_elements', { composition: 'rows', elements: ['a'], by: 1, row: 'd' });
  assert.equal(order(), 'bcda');
  assert.equal(el('rows', 'a').start, 0.1);
  // moved down into b's row: under b
  await run('move_elements', { composition: 'rows', elements: ['d'], by: 0, row: 'b' });
  assert.equal(order(), 'dbca');
  await run('undo', {});
  assert.equal(order(), 'bcda');
  await run('undo', {});
  assert.equal(order(), 'abcd');
  await assert.rejects(run('move_elements', { composition: 'rows', elements: ['a', 'b'], by: 0, row: 'd' }), /row moves one element/);
  await assert.rejects(run('move_elements', { composition: 'rows', elements: ['a'], by: 0, row: 'nope' }), /nope/);
});
