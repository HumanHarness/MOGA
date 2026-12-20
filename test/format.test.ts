// A composition's format: its frame rate and size are chosen when it is made and can change later; the preview and the
// render both follow them.
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { MG } from '../ops/project.ts';
import { registry } from '../ops/registry.ts';
import { createContext } from '../ops/context.ts';
import { tmpProject } from './helpers.ts';
import { fitNested } from '../core/fit.ts';
import { patchJson } from './patch-json.ts';

process.env.MOGA_HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-home-'));
const ctx = createContext(tmpProject());
const run = (name: string, input: Record<string, unknown>): Promise<any> => registry.run(name, input, ctx);
after(() => ctx.renderer.close());

test('a new composition has the frame rate and size asked for, and they can change', async () => {
  const c = await run('new_composition', { name: 'vertical', title: '竖屏', width: 1080, height: 1920, fps: 60 });
  assert.equal(c.name, 'vertical');
  const tl = await run('timeline', { composition: 'vertical' });
  assert.equal(tl.fps, 60);
  assert.equal(tl.width, 1080);
  assert.equal(tl.height, 1920);
  assert.ok(tl.duration > 0);
  await assert.rejects(run('new_composition', { name: 'vertical', width: 1920, height: 1080, fps: 30 }), /exists already/);
  await assert.rejects(run('new_composition', { name: 'odd', width: 1921, height: 1080, fps: 30 }), /even/);
  await run('set_format', { composition: 'vertical', fps: 24 });
  assert.equal((await run('timeline', { composition: 'vertical' })).fps, 24);
  await run('set_format', { composition: 'vertical', width: 1920, height: 1080 });
  const t2 = await run('timeline', { composition: 'vertical' });
  assert.deepEqual([t2.width, t2.height, t2.fps], [1920, 1080, 24]);
  assert.equal((await run('info', {})).compositions.find((x: any) => x.name === 'vertical').fps, 24);
});

test('named formats: 16:9 at 720p to 4K, 9:16 for short video, 1:1, 4:5; an orientation turns them; any frame rate', async () => {
  const meta = async (input: Record<string, unknown>) => (await run('new_composition', input)).meta;
  assert.deepEqual(await meta({ name: 'f-2k', format: '2k' }), { width: 2560, height: 1440, fps: 30, theme: 'light', duration: 5, background: 'transparent' });
  const v = await meta({ name: 'f-short', format: 'vertical', fps: 60 });
  assert.deepEqual([v.width, v.height, v.fps], [1080, 1920, 60]);
  const p = await meta({ name: 'f-4k-tall', format: '4k', orientation: 'portrait', fps: 29.97 });
  assert.deepEqual([p.width, p.height, p.fps], [2160, 3840, 29.97]);
  const f = await meta({ name: 'f-feed', format: 'portrait' });
  assert.deepEqual([f.width, f.height], [1080, 1350]);
  // width and height given win over the format; with neither, 1920×1080
  assert.deepEqual([(await meta({ name: 'f-own', format: '4k', width: 1000, height: 500 })).width], [1000]);
  assert.deepEqual([(await meta({ name: 'f-plain' })).width], [1920]);
  // a new composition paints no ground unless it is given one
  assert.equal((await meta({ name: 'f-ground', background: '{md.sys.color.surface-container}' })).background, '{md.sys.color.surface-container}');
  // a later change of format keeps the frame rate; turning keeps the resolution
  await run('set_format', { composition: 'f-short', orientation: 'landscape' });
  const t = await run('timeline', { composition: 'f-short' });
  assert.deepEqual([t.width, t.height, t.fps], [1920, 1080, 60]);
  await assert.rejects(run('new_composition', { name: 'f-bad', format: 'imax' }), /format/);
});

test('a composition nests in another as a layer, at its own size and time; never in itself', async () => {
  await run('new_composition', { name: 'card', format: 'vertical', duration: 2 });
  await patchJson(run, {
    name: 'card',
    patch: [{ op: 'add', path: '/elements/-', value: { id: 'title', type: 'text', props: { text: '竖屏', x: 540, y: 960, fontSize: 96 } } }],
  });
  await run('new_composition', { name: 'film', format: '1080p', duration: 4 });
  const r = await run('nest_composition', { composition: 'film', nested: 'card', h: 960, start: 1 });
  assert.equal(r.element, 'card');
  assert.deepEqual(r.nested, { name: 'card', width: 1080, height: 1920, fps: 30 });
  // a side not given is the nested composition's own
  assert.deepEqual(r.box, { x: 960, y: 540, w: 1080, h: 960 });
  // it lasts as long as it plays (1 s held, then its own 2 s), like a clip on a timeline, not the outer 4 s
  assert.deepEqual([r.start, r.end], [0, 3]);
  const doc = () => ctx.project.get('compositions', 'film') as { elements: { id: string; end?: unknown }[] };
  assert.equal(doc().elements.find((e) => e.id === 'card')!.end, 3);
  // from in, at rate: the rest of it, sped up; looped or held, as long as what holds it
  await run('new_composition', { name: 'reel', duration: 4 });
  assert.equal((await run('nest_composition', { composition: 'reel', nested: 'card', id: 'fast', in: 0.5, rate: 3 })).end, 0.5);
  assert.equal((await run('nest_composition', { composition: 'reel', nested: 'card', id: 'looped', loop: true })).end, 4);
  const reel = ctx.project.get('compositions', 'reel') as { elements: { id: string; end?: unknown }[] };
  assert.equal(reel.elements.find((e) => e.id === 'looped')!.end, undefined);
  const c = ctx.project.compiled({ composition: 'film' });
  assert.ok(c.nested?.card, 'the nested composition is compiled with the outer one');
  assert.equal(MG.layerOf(c, 'card')!.type, 'composition');
  assert.deepEqual((await run('info', {})).compositions.find((x: any) => x.name === 'film').nests, ['card']);
  // its time: held on its first frame before start, gone after its end unless it loops
  const { nestedTime } = await import('../core/core.ts');
  assert.equal(nestedTime({ start: 1 }, 0.5, c.nested!.card), 0);
  assert.equal(nestedTime({ start: 1 }, 2.5, c.nested!.card), 1.5);
  assert.equal(nestedTime({ start: 1 }, 3.5, c.nested!.card), null);
  assert.equal(nestedTime({ start: 1, loop: true }, 3.5, c.nested!.card), 0.5);
  assert.ok(nestedTime({ start: 1, hold: true }, 9, c.nested!.card)! > 1.9, 'held, it stays on its last frame');
  assert.equal(nestedTime({ rate: 2 }, 0.5, c.nested!.card), 1);
  // a cycle is refused, directly or through another composition
  await assert.rejects(run('nest_composition', { composition: 'card', nested: 'film' }), /nests itself/);
  await assert.rejects(run('nest_composition', { composition: 'film', nested: 'film', id: 'again' }), /nests itself/);
  await assert.rejects(run('nest_composition', { composition: 'film', nested: 'nowhere' }), /does not exist/);
  // a stretched one is a warning; a missing one an error
  await run('set_props', { composition: 'film', layer: 'card', props: { fit: 'fill', w: 1920, h: 1080 } });
  await patchJson(run, {
    name: 'film',
    patch: [{ op: 'add', path: '/elements/-', value: { id: 'gone', type: 'composition', props: { composition: 'nowhere' } } }],
  });
  const lint = await run('lint', { composition: 'film', render: false });
  assert.ok(lint.issues.some((x: any) => x.rule === 'composition/stretched' && x.element === 'card'));
  assert.ok(lint.issues.some((x: any) => x.rule === 'composition/missing' && x.element === 'gone'));
});

test('a crop is the part of a nested composition that is fitted into the box', () => {
  // the whole 200×100 picture in a 100×100 box: contain halves it and centres it
  assert.deepEqual(fitNested({}, 100, 100, 200, 100), { sx: 0.5, sy: 0.5, ox: 0, oy: 25, crop: null });
  // its right half (100×100) fills the box, shifted so the crop's corner lands on the box's
  const f = fitNested({ crop: { x: 100, y: 0, w: 100, h: 100 } }, 100, 100, 200, 100);
  assert.deepEqual([f.sx, f.sy, f.ox, f.oy], [1, 1, -100, 0]);
  // a crop past the picture is cut to it; one of nothing is none
  assert.deepEqual(fitNested({ crop: { x: 150, y: 0, w: 100, h: 100 } }, 50, 100, 200, 100).crop, { x: 150, y: 0, w: 50, h: 100 });
  assert.equal(fitNested({ crop: { x: 200, y: 0, w: 10, h: 10 } }, 50, 100, 200, 100).crop, null);
});

test('new_composition with timeline: "tracks" creates a JSON track composition passing lint, timeline_rows and add_elements', async () => {
  const created = await run('new_composition', { name: 'cut-json', timeline: 'tracks', width: 1280, height: 720, fps: 30, duration: 6 });
  assert.equal(created.name, 'cut-json');
  const raw = ctx.project.get('compositions', 'cut-json') as { timeline?: string; tracks?: { id: string }[]; elements?: unknown[] };
  assert.equal(raw.timeline, 'tracks');
  assert.deepEqual(raw.tracks, [{ id: 'v1' }]);
  assert.deepEqual(raw.elements, []);
  const lint = await run('lint', { composition: 'cut-json', render: false });
  assert.equal(lint.errors, 0);
  const rows = await run('timeline_rows', { composition: 'cut-json' });
  assert.equal(rows.layout, 'tracks');
  assert.deepEqual(
    rows.rows.map((r: { id: string; label: string; clips: unknown[] }) => ({ id: r.id, label: r.label, clips: r.clips.length })),
    [{ id: 'v1', label: '1', clips: 0 }],
  );
  await run('add_elements', { composition: 'cut-json', items: [{ kind: 'text' }], start: 0, end: 2 });
  const after = await run('timeline_rows', { composition: 'cut-json' });
  assert.equal(after.rows[0].clips.length, 1);
  // Default (or timeline: "layers") creates a layer composition with no tracks
  await run('new_composition', { name: 'layers-json', timeline: 'layers' });
  const layered = ctx.project.get('compositions', 'layers-json') as { timeline?: string; tracks?: unknown };
  assert.equal(layered.timeline, undefined);
  assert.equal(layered.tracks, undefined);
  await assert.rejects(run('new_composition', { name: 'bad-kind', timeline: 'edit' }), /timeline/);
});
