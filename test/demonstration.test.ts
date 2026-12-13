import { test } from 'node:test';
import assert from 'node:assert/strict';
import { registry } from '../ops/registry.ts';
import { createContext } from '../ops/context.ts';
import type { RpcResults } from '../core/operation-rpc.ts';
import { tmpProject } from './helpers.ts';

const target = { composition: 'teaser', element: 'sub', t: 0.5, to: 1, text: 'Pause before moving' };
const path = {
  kind: 'path',
  samples: [
    { t: 0, x: 0, y: 0.1 },
    { t: 0.32, x: 0.5, y: 0.4 },
    { t: 0.7, x: 1, y: 0.3 },
  ],
};
const rhythm = { kind: 'rhythm', samples: [{ t: 0 }, { t: 0.231 }, { t: 0.45 }] };

test('feedback keeps the demonstration on its own clock through reload and resolution, without editing the element', async () => {
  const dir = tmpProject();
  const run = <N extends keyof RpcResults | 'get_composition'>(op: N, args: Record<string, unknown>) =>
    registry.run(op, args, createContext(dir)) as Promise<N extends keyof RpcResults ? RpcResults[N] : unknown>;
  const before = await run('get_composition', { name: 'teaser' });
  for (const demonstration of [path, rhythm]) {
    const n = await run('add_note', { ...target, demonstration });
    await run('resolve_note', { composition: 'teaser', id: n.id });
    const timeline = await run('timeline', { composition: 'teaser' });
    assert.ok('notes' in timeline);
    for (const notes of [timeline.notes, await run('list_notes', { composition: 'teaser' })]) {
      const found = notes.find((e: { id: string }) => e.id === n.id);
      assert.ok(found);
      assert.deepEqual(found.demonstration, demonstration);
      assert.equal(found.layer, target.element);
      assert.equal(found.to, target.to);
    }
  }
  assert.deepEqual(await run('get_composition', { name: 'teaser' }), before);
  assert.ok(!('demonstration' in (await run('add_note', target))));
});

test('rejected demonstrations leave no feedback', async () => {
  const ctx = createContext(tmpProject());
  const run = <N extends keyof RpcResults>(op: N, args: Record<string, unknown>) => registry.run(op, args, ctx) as Promise<RpcResults[N]>;
  for (const demonstration of [
    { ...rhythm, samples: [{ t: 0 }] },
    { ...rhythm, samples: [{ t: 0 }, { t: 0 }] },
    { ...rhythm, samples: [{ t: 1 }, { t: 2 }] },
    { ...rhythm, samples: [{ t: 0 }, { t: 10.1 }] },
    {
      ...path,
      samples: [
        { t: 0, x: 0, y: 1 },
        { t: 1, x: 1.1, y: 1 },
      ],
    },
    { ...path, kind: 'rhythm' },
    { ...rhythm, kind: 'path' },
    { ...rhythm, samples: Array.from({ length: 257 }, (_, j) => ({ t: j / 100 })) },
  ])
    await assert.rejects(run('add_note', { ...target, demonstration }));
  assert.equal((await run('list_notes', { composition: 'teaser' })).length, 0);
});
