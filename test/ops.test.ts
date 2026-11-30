// Fast operation tests: no browser, no ffmpeg. Rendering lives in render.test.ts (local only).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { registry } from '../ops/registry.ts';
import { createContext } from '../ops/context.ts';
import { tmpProject } from './helpers.ts';

const ctx = createContext(tmpProject());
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
});

test('set_keyframe late in a scene trips motion/unsettled; moving it back clears it', async () => {
  await run('set_keyframe', { composition: 'teaser', scene: 'intro', layer: 'headline', prop: 'y', from: 590, to: 500, at: 2.5, index: 0 });
  let r = await run('lint', { composition: 'teaser', render: false });
  assert.ok(r.issues.some((x: any) => x.rule === 'motion/unsettled' && x.layer === 'headline'));
  await run('set_keyframe', { composition: 'teaser', scene: 'intro', layer: 'headline', prop: 'y', from: 590, to: 500, at: 0.3, index: 0 });
  r = await run('lint', { composition: 'teaser', render: false });
  assert.equal(r.errors, 0);
});

test('set_props with a raw colour is flagged by the data rules, a token is not', async () => {
  await run('set_props', { composition: 'teaser', scene: 'action', layer: 'ask', props: { color: '#C9822B' } });
  assert.ok((await run('lint', { composition: 'teaser', render: false })).issues.some((x: any) => x.rule === 'token/raw-color'));
  await run('set_props', { composition: 'teaser', scene: 'action', layer: 'ask', props: { color: '{md.sys.color.on-surface}' } });
  assert.equal((await run('lint', { composition: 'teaser', render: false })).issues.length, 0);
});

test('component layers are checked against the m3e-kit schemas', async () => {
  const comps = await run('list_components', {});
  assert.ok(comps.find((c: any) => c.tag === 'm3e-button').animatable.includes('pressed'));
  assert.ok((await run('list_components', { tag: 'm3e-switch' })).properties.checked);
  const rules = async () => (await run('lint', { composition: 'teaser', render: false })).issues.map((x: any) => `${x.rule} ${x.message}`);
  await run('set_props', { composition: 'teaser', scene: 'action', layer: 'cta', props: { attrs: { label: 'Go', variant: 'glossy', colour: 'red' } } });
  const bad = await rules();
  assert.ok(bad.some((m: string) => m.startsWith('component/prop') && m.includes('glossy')));
  assert.ok(bad.some((m: string) => m.startsWith('component/prop') && m.includes('no prop "colour"')));
  await run('set_props', { composition: 'teaser', scene: 'action', layer: 'cta', props: { tag: 'm3e-buton', attrs: { label: 'Go' } } });
  assert.ok((await rules()).some((m: string) => m.startsWith('component/unknown')));
  await run('set_props', { composition: 'teaser', scene: 'action', layer: 'cta', props: { tag: 'm3e-button', attrs: { label: 'Go', variant: 'tonal' } } });
  assert.deepEqual(await rules(), []);
});

test('a composition shows in another language from locales/<lang>.json, and gaps are flagged', async () => {
  assert.deepEqual((await run('info', {})).langs, ['zh', 'en']);
  const strings = await run('list_strings', { lang: 'en' });
  assert.ok(strings.some((x: any) => x.source === '建一个技术小队' && x.translation === 'Build a tech squad'));
  const en = ctx.project.compiled({ composition: 'teaser', lang: 'en' });
  const layer = (sc: string, l: string) => en.scenes.find((s) => s.id === sc)!.layers.find((x) => x.id === l)!;
  assert.equal(layer('action', 'ask').props.text, 'One sentence, one squad');
  const cta = ctx.project.compiled({ asset: 'ctaButton', lang: 'en' }).scenes[0].layers[0];
  assert.equal((cta.props.attrs as any).label, 'Build a tech squad');
  await run('put_strings', { lang: 'en', strings: { Go: 'Go' } }); // an earlier test relabelled the CTA
  assert.equal((await run('lint', { composition: 'teaser', lang: 'en', render: false })).issues.length, 0);
  await run('put_strings', { lang: 'en', strings: { '一句话，组一支小队': null } });
  const issues = (await run('lint', { composition: 'teaser', lang: 'en', render: false })).issues;
  assert.ok(issues.some((x: any) => x.rule === 'i18n/missing' && x.layer === 'ask'));
  assert.equal(ctx.project.compiled({ composition: 'teaser', lang: 'en' }).scenes[2].layers[0].props.text, '一句话，组一支小队');
  await assert.rejects(run('still', { composition: 'teaser', t: [1], lang: 'fr' }), /no translations for "fr"/);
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

test('times snap to whole frames; seconds, frames and beats agree', async () => {
  const { MG } = await import('../ops/project.ts');
  const c = ctx.project.compiled({ composition: 'teaser' });
  assert.equal(c.frames, 320);
  assert.equal(MG.duration(c), 320 / 30);
  for (const s of c.scenes) assert.equal(s.start, s.startFrame / 30);
  assert.deepEqual(MG.frameRange(c, { scene: 'team' }), MG.frameRange(c, { from: '4b', to: '160f' }));
  assert.equal(MG.frameRange(c, { from: 2.667, to: 5.333 }).frames, 80);
});

test('a keyframe between frames is reported as timeline/off-frame with the frame to use', async () => {
  await run('set_keyframe', { composition: 'teaser', scene: 'intro', layer: 'kicker', prop: 'w', from: 0, to: 220, at: 0.15, index: 0 });
  const r = await run('lint', { composition: 'teaser', render: false });
  const x = r.issues.find((i: any) => i.rule === 'timeline/off-frame');
  assert.match(x.fix, /"5f"/);
  await run('set_keyframe', { composition: 'teaser', scene: 'intro', layer: 'kicker', prop: 'w', from: 0, to: 220, at: '5f', index: 0 });
  assert.equal((await run('lint', { composition: 'teaser', render: false })).issues.length, 0);
});
