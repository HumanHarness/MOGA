// Which compositions use a composition (used_in): the preview's way up a level, from a nested composition to the element
// that shows it, at the time it plays there.
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { registry } from '../ops/registry.ts';
import { createContext } from '../ops/context.ts';
import { tmpProject } from './helpers.ts';

process.env.MOGA_HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-home-'));
const ctx = createContext(tmpProject());
const run = (name: string, input: Record<string, unknown>): Promise<any> => registry.run(name, input, ctx);
after(() => ctx.renderer.close());

test('a composition nothing nests is used nowhere; one nested once names its element and where its time plays', async () => {
  await run('new_composition', { name: 'logo', duration: 2 });
  await run('new_composition', { name: 'intro', duration: 10 });
  assert.deepEqual(await run('used_in', { composition: 'logo' }), []);
  // from 3 s, playing 0.5 s in at double speed: logo's 1.5 s is 3 + (1.5 − 0.5) / 2 = 3.5 s into intro
  await run('nest_composition', { composition: 'intro', nested: 'logo', id: 'badge', in: 0.5, rate: 2 });
  await run('edit_elements', { composition: 'intro', elements: [{ element: 'badge', start: 3, end: 6 }] });
  const [use] = await run('used_in', { composition: 'logo', t: 1.5 });
  assert.deepEqual(use, { composition: 'intro', element: 'badge', in: '', start: 3, end: 6, at: 3.5 });
  // a time past the element's stretch is held inside it
  assert.equal((await run('used_in', { composition: 'logo', t: 99 }))[0].at, 6 - 1 / 30);
  // the composition at the top is used nowhere
  assert.deepEqual(await run('used_in', { composition: 'intro' }), []);
});

test('a composition nested in several, and twice in one, lists each element; one inside a nested composition too', async () => {
  await run('new_composition', { name: 'outro', duration: 8 });
  await run('patch_composition', {
    name: 'outro',
    patch: [
      {
        op: 'add',
        path: '/elements/-',
        value: {
          id: 'end-card',
          type: 'composition',
          start: 2,
          end: 8,
          elements: [{ id: 'logo-end', type: 'composition', start: 1, end: 3, props: { composition: 'logo' } }],
        },
      },
      { op: 'add', path: '/elements/-', value: { id: 'logo-again', type: 'composition', start: 0, end: 1, props: { composition: 'logo' } } },
    ],
  });
  const uses = await run('used_in', { composition: 'logo', t: 0.5 });
  const by = (id: string) => uses.find((u: any) => u.element === id);
  assert.deepEqual(new Set(uses.map((u: any) => u.composition)), new Set(['intro', 'outro']));
  assert.equal(uses.length, 3);
  // inside the inline nested composition end-card, its times are the outer composition's: 2 + 1
  assert.deepEqual(by('logo-end'), { composition: 'outro', element: 'logo-end', in: 'end-card', start: 3, end: 5, at: 3.5 });
  assert.equal(by('logo-again').at, 0.5);
});
