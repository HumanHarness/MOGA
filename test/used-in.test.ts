// Which compositions use a composition (used_in): the preview's way up a level, from a nested composition to the element
// that shows it, at the time it plays there.
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { recent } from '../core/log.ts';
import { head } from '../ops/history.ts';
import { createHandler, listen } from '../server/http.ts';
import { requestOperation } from '../studio/operation-client.ts';
import { registry } from '../ops/registry.ts';
import { createContext } from '../ops/context.ts';
import { jsonProject } from './helpers.ts';
import { patchJson } from './patch-json.ts';

process.env.MOGA_HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-home-'));
const ctx = createContext(jsonProject());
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
  await patchJson(run, {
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
  assert.deepEqual(uses, [
    { composition: 'intro', element: 'badge', in: '', start: 3, end: 6, at: 3 },
    { composition: 'outro', element: 'logo-again', in: '', start: 0, end: 1, at: 0.5 },
    // Inside end-card, the instance starts 2 + 1 seconds into outro.
    { composition: 'outro', element: 'logo-end', in: 'end-card', start: 3, end: 5, at: 3.5 },
  ]);
});

test('HTTP lists named instances and maps a loop to the nearest outer frame through the read-only operation', async (t) => {
  const local = createContext(jsonProject());
  t.after(() => local.renderer.close());
  await registry.run('new_composition', { name: 'badge', duration: 2 }, local);
  await registry.run(
    'put_composition',
    {
      name: 'parent',
      composition: {
        version: 2,
        meta: { duration: 8, fps: 24 },
        elements: [
          { type: 'composition', id: 'copy', name: 'Badge copy', start: 1, end: 7, props: { composition: 'badge', in: 0.75, start: 0.5, rate: 2, loop: true } },
        ],
      },
    },
    local,
  );
  const before = head(local.project)?.id;
  local.project.config.view = { hub: '', token: '', project: '', name: 'Preview', include: [], allow_copy: false, size: 0, opened: '' };
  await assert.rejects(registry.run('new_composition', { name: 'blocked' }, local), /view of a public link/);
  const server = await listen(createHandler(local.project, { registry, ctx: local }));
  t.after(() => {
    server.close();
  });
  const base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
  const row = { composition: 'parent', element: 'copy', name: 'Badge copy', in: '', start: 1, end: 7 };
  const query = (composition: string, t?: number) => requestOperation(base, 'used_in', { composition, t }).then((r) => r.json());
  assert.deepEqual(await query('badge'), { ok: true, result: [row] });
  assert.deepEqual(await query('parent'), { ok: true, result: [] });
  // Offset 0.75 in a 2 s loop, start delay 0.5, double speed: 1 + 0.5 + (2 + 0.2 - 0.75)/2, snapped to frame 53.
  const timed = { ok: true, result: [{ ...row, at: 53 / 24 }] };
  assert.deepEqual(await query('badge', 0.2), timed);
  const legacy = await fetch(base + '/api/ops/used_in', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ composition: 'badge', t: '0.2', extra: true }),
  });
  assert.deepEqual(await legacy.json(), timed);
  const bad = await query('badge', -1);
  assert.ok(!bad.ok && bad.ref && bad.error.includes('invalid input'));
  assert.ok(recent().some((e) => e.ev === 'op.used_in' && e.surface === 'http' && e.ref === bad.ref));
  assert.equal(head(local.project)?.id, before);
});
