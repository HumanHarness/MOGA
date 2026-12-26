// Fast operation tests: no browser, no ffmpeg. Rendering lives in render*.test.ts (local only).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { geometry, OPERATIONS, registry, validator } from '../ops/registry.ts';
import { createContext } from '../ops/context.ts';
import { jsonProject } from './helpers.ts';

const ctx = createContext(jsonProject());
// results are checked by value here, so they are typed loosely
const run = (name: string, input: Record<string, unknown>): Promise<any> => registry.run(name, input, ctx);

test('info lists the example project', async () => {
  const i = await run('info', {});
  assert.equal(i.compositions[0].name, 'teaser');
  assert.ok(i.assets.includes('botCard'));
});

test('list_assets reports where each asset is used', async () => {
  const a = await run('list_assets', {});
  assert.deepEqual(a.find((x: any) => x.name === 'botCard').usedBy, ['teaser']);
});

test('inputs are validated against the schema', async () => {
  await assert.rejects(run('set_keyframe', { composition: 'teaser' }), /invalid input/);
  await assert.rejects(run('get_asset', { name: '../etc' }), /invalid input/);
  // schemas compile on first use, so a schema Ajv cannot compile is caught here rather than when it is first called
  for (const o of OPERATIONS) assert.equal(typeof validator(o), 'function', o.name);
});

test('times snap to whole frames; seconds, frames and beats agree', async () => {
  const { MG } = await import('../ops/project.ts');
  const c = ctx.project.compiled({ composition: 'teaser' });
  assert.equal(c.frames, 320);
  assert.equal(MG.duration(c), 320 / 30);
  for (const s of c.groups) assert.equal(s.start, s.startFrame / 30);
  assert.deepEqual(MG.frameRange(c, { element: 'team' }), MG.frameRange(c, { from: '4b', to: '160f' }));
  assert.equal(MG.frameRange(c, { from: 2.667, to: 5.333 }).frames, 80);
});

test('remove deletes any kind through the operation that owns it', async () => {
  await run('put_asset', { name: 'scrap', asset: { type: 'rect', props: { w: 10, h: 10 } } });
  assert.ok(ctx.project.list('assets').includes('scrap'));
  await run('remove', { kind: 'asset', id: 'scrap' });
  assert.ok(!ctx.project.list('assets').includes('scrap'));
  await assert.rejects(run('remove', { kind: 'asset', id: 'scrap' }), /scrap/);
});

test('geometry: a box in the frame as center, corners, the ninth it sits in and its margins', () => {
  const g = geometry({ x: 1500, y: 800, w: 300, h: 200 }, 1920, 1080);
  assert.deepEqual(g.center, [1650, 900]);
  assert.deepEqual(g.corners, { tl: [1500, 800], tr: [1800, 800], bl: [1500, 1000], br: [1800, 1000] });
  assert.equal(g.place, 'bottom-right');
  assert.deepEqual(g.margin, { left: 1500, right: 120, top: 800, bottom: 80 });
  assert.equal(geometry({ x: 860, y: 490, w: 200, h: 100 }, 1920, 1080).place, 'center');
  assert.equal(geometry({ x: 860, y: 10, w: 200, h: 100 }, 1920, 1080).place, 'top');
});
