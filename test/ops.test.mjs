import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { registry } from '../ops/registry.mjs';
import { createContext } from '../ops/context.mjs';
import { tmpProject } from './helpers.mjs';

const ctx = createContext(tmpProject());
const run = (name, input) => registry.run(name, input, ctx);
after(() => ctx.renderer.close());

test('info lists the example project', async () => {
  const i = await run('info', {});
  assert.equal(i.compositions[0].name, 'teaser');
  assert.ok(i.assets.includes('botCard'));
});

test('list_assets reports where each asset is used', async () => {
  const a = await run('list_assets', {});
  assert.deepEqual(a.find((x) => x.name === 'botCard').usedBy, ['teaser']);
});

test('inputs are validated against the schema', async () => {
  await assert.rejects(run('set_keyframe', { composition: 'teaser' }), /invalid input/);
  await assert.rejects(run('get_asset', { name: '../etc' }), /invalid input/);
});

test('set_keyframe late in a scene trips motion/unsettled; moving it back clears it', async () => {
  await run('set_keyframe', { composition: 'teaser', scene: 'intro', layer: 'headline', prop: 'y', from: 590, to: 500, at: 2.5, index: 0 });
  let r = await run('lint', { composition: 'teaser', render: false });
  assert.ok(r.issues.some((x) => x.rule === 'motion/unsettled' && x.layer === 'headline'));
  await run('set_keyframe', { composition: 'teaser', scene: 'intro', layer: 'headline', prop: 'y', from: 590, to: 500, at: 0.3, index: 0 });
  r = await run('lint', { composition: 'teaser', render: false });
  assert.equal(r.errors, 0);
});

test('set_props with a raw colour is flagged, a token is not', async () => {
  await run('set_props', { composition: 'teaser', scene: 'action', layer: 'ask', props: { color: '#C9822B' } });
  const r = await run('lint', { composition: 'teaser' });
  assert.ok(r.issues.some((x) => x.rule === 'token/raw-color'));
  assert.ok(r.issues.some((x) => x.rule === 'a11y/contrast'));
  await run('set_props', { composition: 'teaser', scene: 'action', layer: 'ask', props: { color: '{color.onSurface}' } });
  assert.equal((await run('lint', { composition: 'teaser' })).issues.length, 0);
});

test('patch_composition applies JSON Patch and refuses a broken result', async () => {
  await run('patch_composition', { name: 'teaser', patch: [{ op: 'replace', path: '/scenes/2/transition/type', value: 'push' }] });
  assert.equal((await run('get_composition', { name: 'teaser' })).scenes[2].transition.type, 'push');
  await assert.rejects(run('patch_composition', { name: 'teaser', patch: [{ op: 'replace', path: '/nope/x', value: 1 }] }), /does not exist/);
});

test('notes round-trip: add, list open, resolve', async () => {
  const n = await run('add_note', { composition: 'teaser', t: 6.4, layer: 'cta', text: '按钮按下太快，晚半拍' });
  assert.equal(n.scene, 'action');
  assert.equal((await run('list_notes', { composition: 'teaser', status: 'open' })).length, 1);
  await run('resolve_note', { composition: 'teaser', id: n.id, resolution: 'pressed at 1.65s' });
  assert.equal((await run('list_notes', { composition: 'teaser', status: 'open' })).length, 0);
});

test('still renders PNGs headlessly for compositions and assets', async () => {
  const s = await run('still', { composition: 'teaser', t: [4.4] });
  assert.match(s[0].file, /\.png$/);
  const a = await run('still', { asset: 'botCard', t: [1.5], theme: 'dark' });
  assert.match(a[0].file, /dark\.png$/);
});
