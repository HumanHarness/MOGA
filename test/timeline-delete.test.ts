// delete_elements (docs/decisions/timeline.md §5): elements out in one change; with ripple (track compositions) what
// comes after on the tracks that sync closes the gap, so later frames show what they did exactly that much earlier.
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
const at = (name: string, id: string) => {
  const e = MG.findElement(doc(name), id)?.el;
  return e ? [Number(e.start ?? 0), Number(e.end)] : null;
};
const shape = (id: string, track: string, start: number, end: number, more: Partial<Layer> = {}): Layer => ({
  id,
  type: 'shape',
  track,
  start,
  end,
  props: { x: 1 },
  ...more,
});

test('delete_elements: one change takes them out and one undo brings them back; a layer composition has no ripple', async () => {
  await put('lay', {
    version: 2,
    meta,
    elements: [
      { id: 'a', type: 'shape', start: 0, end: 2, props: { x: 1 } },
      { id: 'b', type: 'shape', start: 2, end: 4, props: { x: 1 } },
      { id: 'c', type: 'shape', start: 4, end: 6, props: { x: 1 } },
    ],
  });
  const r = await run('delete_elements', { composition: 'lay', elements: ['a', 'c'] });
  assert.deepEqual(r, { elements: ['a', 'c'] });
  assert.deepEqual(
    (doc('lay').elements ?? []).map((e) => e.id),
    ['b'],
  );
  await run('undo', {});
  assert.deepEqual(
    (doc('lay').elements ?? []).map((e) => e.id),
    ['a', 'b', 'c'],
  );
  await assert.rejects(run('delete_elements', { composition: 'lay', elements: ['b'], ripple: true }), /ripple is for track compositions/);
});

test('delete_elements ripple: later elements on its track and the tracks that sync move earlier by its length; a track that does not sync stays', async () => {
  await put('reel', {
    version: 2,
    meta,
    timeline: 'tracks',
    tracks: [{ id: 'v1' }, { id: 'v2' }, { id: 'm', sync: false }],
    elements: [shape('a', 'v1', 0, 2), shape('b', 'v1', 2, 5), shape('c', 'v1', 5, 7), shape('t', 'v2', 6, 8), shape('s', 'm', 6, 8)],
  });
  const r = await run('delete_elements', { composition: 'reel', elements: ['b'], ripple: true });
  assert.deepEqual(r.elements, ['b']);
  assert.deepEqual(at('reel', 'c'), [2, 4]);
  assert.deepEqual(at('reel', 't'), [3, 5]);
  assert.deepEqual(at('reel', 's'), [6, 8]);
  assert.deepEqual(at('reel', 'a'), [0, 2]);
  // two at once, each gap closed: t started inside c's span, so only a's length moves it
  await run('undo', {});
  await run('delete_elements', { composition: 'reel', elements: ['a', 'c'], ripple: true });
  assert.deepEqual(at('reel', 'b'), [0, 3]);
  assert.deepEqual(at('reel', 't'), [4, 6]);
});

test('delete_elements: refused on a locked track or element, when a ripple would move a locked one or run into another, and on a stale base', async () => {
  await put('lk', {
    version: 2,
    meta,
    timeline: 'tracks',
    tracks: [{ id: 'v1' }, { id: 'v2', locked: true }, { id: 'v3' }],
    elements: [
      shape('a', 'v1', 0, 2),
      shape('b', 'v1', 2, 4, { locked: true }),
      shape('k', 'v2', 1, 3),
      shape('x', 'v3', 0, 1),
      shape('y', 'v3', 1, 3),
      shape('z', 'v3', 3, 4),
    ],
  });
  await assert.rejects(run('delete_elements', { composition: 'lk', elements: ['k'] }), /locked/);
  await assert.rejects(run('delete_elements', { composition: 'lk', elements: ['b'] }), /locked/);
  await assert.rejects(run('delete_elements', { composition: 'lk', elements: ['a'], ripple: true }), /locked/);
  await put('ov', {
    version: 2,
    meta,
    timeline: 'tracks',
    tracks: [{ id: 'v1' }, { id: 'v2' }],
    elements: [shape('a', 'v1', 0, 2), shape('b', 'v1', 2, 4), shape('long', 'v2', 0, 3), shape('after', 'v2', 3, 5)],
  });
  // b moves back to 0–2 on v1, fine; after (v2, from 3) would move to 1, into long
  await assert.rejects(run('delete_elements', { composition: 'ov', elements: ['a'], ripple: true }), /run them into each other/);
  const base = history.head(ctx.project)!.id;
  await run('trim_elements', { composition: 'ov', elements: ['b'], edge: 'tail', by: -1 });
  await assert.rejects(run('delete_elements', { composition: 'ov', elements: ['b'], base }), /changed since/);
  assert.deepEqual((await run('delete_elements', { composition: 'ov', elements: ['after'], base })).elements, ['after']);
});
