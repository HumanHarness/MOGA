// slip_elements (docs/decisions/timeline.md §5): an element that plays a source keeps its place and length and shows
// another stretch of it; refused before the source starts, past its end, for what plays no source, a keyframed in and
// a locked element or track; one undo.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createContext } from '../ops/context.ts';
import { registry } from '../ops/registry.ts';
import type { Doc } from '../core/types.ts';
import { tmpProject } from './helpers.ts';

const ctx = createContext(tmpProject());
const run = (name: string, input: Record<string, unknown>): Promise<any> => registry.run(name, input, ctx);
const meta = { width: 96, height: 64, fps: 10, duration: 10 };
const read = (name: string): Doc => JSON.parse(fs.readFileSync(path.join(ctx.project.dir, 'compositions', name + '.json'), 'utf8'));
const el = (id: string) => read('host').elements!.find((e) => e.id === id)!;

test('slip_elements: in moves by the frames given (times its rate), place and length stay; bounds refused; one undo', async () => {
  // a 5 s shot shown for 2 s from its second 1
  await run('put_composition', {
    name: 'shot',
    composition: { version: 2, meta: { ...meta, duration: 5 }, elements: [{ id: 'r', type: 'shape', props: { x: 1 } }] },
  });
  await run('put_composition', {
    name: 'host',
    composition: {
      version: 2,
      meta,
      timeline: 'tracks',
      tracks: [{ id: 'v1' }],
      elements: [
        { id: 'n', type: 'composition', track: 'v1', start: 2, end: 4, props: { composition: 'shot', in: 1 } },
        { id: 'fast', type: 'composition', track: 'v1', start: 5, end: 6, props: { composition: 'shot', in: 0, rate: 2 } },
        { id: 'box', type: 'shape', track: 'v1', start: 7, end: 8, props: { x: 1 } },
      ],
    },
  });
  const r = await run('slip_elements', { composition: 'host', elements: ['n'], by: 5 });
  assert.deepEqual(r.elements, [{ element: 'n', in: 1.5 }]);
  assert.equal(el('n').start, 2);
  assert.equal(el('n').end, 4);
  await run('slip_elements', { composition: 'host', elements: ['fast'], by: 5 });
  assert.equal(el('fast').props!.in, 1, 'at rate 2, half a second of the timeline is a second of the source');

  await assert.rejects(run('slip_elements', { composition: 'host', elements: ['n'], by: -16 }), /before its start.*15 frames earlier/);
  await assert.rejects(run('slip_elements', { composition: 'host', elements: ['n'], by: 16 }), /past the end of its source.*15 frames later/);
  await run('slip_elements', { composition: 'host', elements: ['n'], by: 15 });
  assert.equal(el('n').props!.in, 3, 'up to the end exactly');
  await assert.rejects(run('slip_elements', { composition: 'host', elements: ['box'], by: 1 }), /plays no source/);

  await run('undo', {});
  assert.equal(el('n').props!.in, 1.5);
  await run('set_track', { composition: 'host', tracks: ['v1'], locked: true });
  await assert.rejects(run('slip_elements', { composition: 'host', elements: ['n'], by: 1 }), /locked/);
});
