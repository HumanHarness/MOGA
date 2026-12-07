// The values a person tunes on every kind of element (core/param-catalog.ts, element_params, set_param): where it sits,
// how it shows and its type's own, in groups; a camera's eight; a sound's volume; none for a group. Values that change
// at once are listed but never keyframed, each label is a Studio word in every language, and the sample's real
// keyframes come back as stops.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { parse } from 'yaml';
import { registry } from '../ops/registry.ts';
import { createContext } from '../ops/context.ts';
import { tmpProject } from './helpers.ts';
import { paramsOf, type Param } from '../core/params.ts';
import { CAMERA, LOOK, OWN, TRANSFORM, labelKey } from '../core/param-catalog.ts';

const groups = (ps: Param[]) => [...new Set(ps.map((p) => p.group))];
const names = (ps: Param[], group?: string) => ps.filter((p) => !group || p.group === group).map((p) => p.name);
const fixed = (ps: Param[]) => ps.filter((p) => !p.keyable).map((p) => p.name);
const TRANSFORM_NAMES = ['x', 'y', 'w', 'h', 'scale', 'rotate', 'tiltX', 'tiltY', 'z'];
const LOOK_NAMES = ['opacity', 'blur', 'clipX', 'clipY', 'clipW', 'clipH', 'clipR'];

test('every element on screen: where it sits, how it shows, then its own', () => {
  const text = paramsOf('text', { text: 'Hi', fontSize: 96, color: '#fff' });
  assert.deepEqual(groups(text), ['transform', 'look', 'text']);
  assert.deepEqual(names(text, 'transform'), TRANSFORM_NAMES);
  assert.deepEqual(names(text, 'look'), LOOK_NAMES);
  assert.deepEqual(names(text, 'text'), ['color', 'fontSize', 'letterSpacing', 'fontWeight', 'text', 'font', 'align', 'wrap']);
  // tracking and weight move; the words, the font, the alignment and wrapping change at once
  assert.deepEqual(fixed(text), ['text', 'font', 'align', 'wrap']);
  assert.equal(text.find((p) => p.name === 'fontSize')!.value, 96);
  assert.equal(text.find((p) => p.name === 'fontWeight')!.value, 700, 'where it rests when the element sets none');

  // a shape's draw needs a path (or a line); a rect has none
  const path = paramsOf('shape', { d: 'M0 0L10 10' });
  assert.deepEqual(names(path, 'shape'), ['draw', 'drawStart', 'fill', 'stroke', 'strokeWidth', 'radius', 'd', 'shadow']);
  assert.deepEqual(fixed(path), ['d', 'shadow']);
  assert.deepEqual(names(paramsOf('rect', {}), 'shape'), ['fill', 'stroke', 'strokeWidth', 'radius', 'shadow']);

  const video = paramsOf('video', { src: 'media:a', rate: 0.5 });
  assert.deepEqual(names(video, 'video'), ['rate', 'radius', 'fill', 'stroke', 'strokeWidth', 'src', 'fit', 'shadow']);
  // a keyed rate would jump the picture (time is not integrated over it), so it is set where it rests
  assert.deepEqual(fixed(video), ['rate', 'src', 'fit', 'shadow']);
  assert.equal(video.find((p) => p.name === 'rate')!.value, 0.5);
  assert.deepEqual(names(paramsOf('image', { src: 'media:b' }), 'image'), ['radius', 'fill', 'stroke', 'strokeWidth', 'src', 'fit', 'shadow']);

  // a nested composition is an element like the others
  const nested = paramsOf('composition', { composition: 'intro' });
  assert.deepEqual(groups(nested), ['transform', 'look', 'composition']);
  assert.deepEqual(names(nested, 'composition'), ['radius', 'rate', 'fit', 'shadow']);
  assert.deepEqual(fixed(nested), ['rate', 'fit', 'shadow']);
  assert.deepEqual(names(paramsOf('html', { src: '/sites/a/html/part-1.html' }), 'html'), ['radius', 'src']);

  // an adjustment has no box: its opacity (how much of the grade) and the grade
  const grade = paramsOf('adjustment', {});
  assert.deepEqual(groups(grade), ['look', 'adjustment']);
  assert.deepEqual(names(grade, 'look'), ['opacity']);
  assert.deepEqual(fixed(grade), ['lut']);
});

test('a code element keeps its params and a component its props, after its transform and look', () => {
  const code = paramsOf('code', { params: { angle: { type: 'number', default: 30 } } });
  assert.deepEqual(groups(code), ['transform', 'look', 'code']);
  assert.deepEqual(names(code, 'code'), ['angle']);
  const schema = { properties: { progress: { type: 'number', 'x-m3e-animatable': true }, opacity: { type: 'number' } } } as never;
  const comp = paramsOf('component', { tag: 'm3e-x' }, schema);
  assert.deepEqual(groups(comp), ['transform', 'look', 'component']);
  // an attr named as a built-in prop keeps its name, and the built-in steps aside, so a name is one value
  assert.deepEqual(names(comp, 'component'), ['progress', 'opacity']);
  assert.equal(comp.filter((p) => p.name === 'opacity').length, 1);
  assert.equal(comp.find((p) => p.name === 'opacity')!.prop, 'attr:opacity');
});

test('a sound has its volume, a camera its eight, a group none', () => {
  const sound = paramsOf('audio', { src: 'media:m', volume: 0.6, fadeIn: 1 });
  assert.deepEqual(
    sound.map((p) => [p.group, p.name, p.value, p.keyable]),
    [['audio', 'volume', 0.6, true]],
  );
  const cam = paramsOf('camera', { x: 960, y: 540, zoom: 1, focus: '@hero', aperture: 4 });
  assert.deepEqual(names(cam), ['x', 'y', 'zoom', 'z', 'roll', 'lens', 'focus', 'aperture']);
  assert.ok(cam.every((p) => p.group === 'camera' && p.keyable));
  const focus = cam.find((p) => p.name === 'focus')!;
  assert.equal(focus.type, 'focus');
  assert.equal(focus.value, '@hero');
  assert.equal(paramsOf('camera', { focus: 300 }).find((p) => p.name === 'focus')!.value, 300);
  assert.deepEqual(paramsOf('group', { x: 1 }), []);
});

test('the clip box is one control of five values, each keyframed on its own', () => {
  const look = paramsOf('image', { clipX: 100, clipW: 400 }).filter((p) => p.compound === 'clip');
  assert.deepEqual(
    look.map((p) => [p.name, p.value, p.keyable]),
    [
      ['clipX', 100, true],
      ['clipY', 0, true],
      ['clipW', 400, true],
      ['clipH', 0, true],
      ['clipR', 0, true],
    ],
  );
});

test('some values of each type show unfolded; each label is a Studio word in every language', () => {
  const common = (kind: string, props = {}) =>
    paramsOf(kind, props)
      .filter((p) => p.common)
      .map((p) => p.name);
  assert.deepEqual(common('text'), ['x', 'y', 'scale', 'rotate', 'opacity', 'color', 'fontSize']);
  assert.deepEqual(common('shape', { d: 'M0 0' }), ['x', 'y', 'scale', 'rotate', 'opacity', 'draw', 'radius']);
  assert.deepEqual(common('video'), ['x', 'y', 'scale', 'rotate', 'opacity', 'rate', 'radius']);
  assert.deepEqual(common('audio'), ['volume']);
  const words: Record<string, Record<string, string>> = {};
  for (const f of ['call.yml', 'params.yml']) Object.assign(words, parse(fs.readFileSync(new URL(`../studio/locales/${f}`, import.meta.url), 'utf8')));
  const want = [
    ...TRANSFORM.map((b) => labelKey('transform', b.prop)),
    ...LOOK.map((b) => labelKey('look', b.prop)),
    'call.prop.clip',
    ...Object.entries(OWN).flatMap(([g, list]) => list!.map((b) => labelKey(g as never, b.prop))),
    ...CAMERA.map((b) => labelKey('camera', b.prop)),
    ...['transform', 'look', ...Object.keys(OWN), 'camera', 'code', 'component'].map((g) => `params.group.${g}`),
  ];
  const missing = want.filter((k) => !words[k] || ['en', 'zh', 'zh-Hant', 'ja', 'ko', 'es', 'de', 'fr', 'pt'].some((l) => !words[k]![l]));
  assert.deepEqual(missing, []);
  assert.equal(words['params.camera.z']!.zh, '推拉');
});

test('element_params on the sample: text, shape, nested composition, sound and camera come back with their real stops', async () => {
  const ctx = createContext(tmpProject('sample'));
  const run = (name: string, input: Record<string, unknown>): Promise<any> => registry.run(name, input, ctx);
  const value = (a: any, name: string) => a.params.find((p: any) => p.name === name);

  // a text of a nested composition: its own keyframes, and the presets that move it beside them
  const num = await run('element_params', { composition: 'el-ch1', element: 'num' });
  assert.equal(num.type, 'text');
  assert.deepEqual(groups(num.params), ['transform', 'look', 'text']);
  assert.deepEqual(
    value(num, 'opacity').stops.map((s: any) => [s.t, s.v]),
    [
      [3, 1],
      [3.25, 0],
    ],
  );
  assert.deepEqual(value(num, 'opacity').presets, ['fade-out']);
  assert.deepEqual(value(num, 'scale').presets, ['pop']);
  assert.equal(value(num, 'scale').stops, undefined, "a preset's moves are not keyframes");
  assert.equal(value(num, 'text').value, '01');
  assert.equal(value(num, 'fontSize').value, 104);

  // a drawn shape: its draw and stroke colour keyframes
  const trail = await run('element_params', { composition: 'moga-promo', element: 'trail-0' });
  assert.equal(trail.type, 'shape');
  assert.ok(value(trail, 'draw').stops.length > 10);
  assert.deepEqual(
    value(trail, 'stroke').stops.map((s: any) => s.v),
    ['{md.sys.color.primary-container}', '#4e5e8c'],
  );

  // a nested composition: its fade and its clip box opening, each clip value on its own
  const nested = await run('element_params', { composition: 'moga-promo', element: 's1-el-type-name-hold' });
  assert.equal(nested.type, 'composition');
  for (const [name, from, to] of [
    ['clipW', 280, 4480],
    ['clipH', 280, 4480],
    ['clipR', 70, 1120],
  ] as const)
    assert.deepEqual(
      value(nested, name).stops.map((s: any) => s.v),
      [from, to],
      name,
    );
  assert.equal(value(nested, 'clipY').value, -110);
  assert.equal(value(nested, 'clipW').compound, 'clip');
  assert.deepEqual(
    nested.keys.map((k: any) => k.t),
    [...new Set([...value(nested, 'opacity').stops, ...value(nested, 'clipW').stops].map((s: any) => s.t))].sort((a, b) => a - b),
  );

  // a sound: its volume only
  const sound = await run('element_params', { composition: 'moga-promo', element: 'launch-sequence' });
  assert.equal(sound.type, 'audio');
  assert.deepEqual(names(sound.params), ['volume']);

  // the camera: focus follows an element, then pulls to a fixed depth
  const cam = await run('element_params', { composition: 'moga-promo', element: '@camera' });
  assert.equal(cam.type, 'camera');
  assert.deepEqual(names(cam.params), ['x', 'y', 'zoom', 'z', 'roll', 'lens', 'focus', 'aperture']);
  assert.equal(value(cam, 'lens').value, 1600);
  assert.equal(value(cam, 'focus').value, '@shape');
  const pull = value(cam, 'focus').stops.map((s: any) => s.v);
  assert.equal(pull[0], '@shape');
  assert.equal(typeof pull.at(-1), 'number');
  assert.ok(value(cam, 'x').stops.length > 100);
  assert.ok(cam.keys.length > 100);

  // a composition of elements has none, and says so when set
  await run('new_composition', { name: 'g' });
  await run('put_composition', {
    name: 'g',
    composition: {
      version: 2,
      meta: { width: 1920, height: 1080, fps: 30, duration: 4 },
      elements: [{ id: 'grp', type: 'composition', elements: [{ id: 'a', type: 'text', props: { text: 'A' } }] }],
    },
  });
  const grp = await run('element_params', { composition: 'g', element: 'grp' });
  assert.equal(grp.type, 'group');
  assert.deepEqual(grp.params, []);
  await assert.rejects(run('set_param', { composition: 'g', element: 'grp', name: 'x', value: 3 }), /no values to tune/);
});

test("set_param keys, splits and sets any element's values, and a camera's focus as an element or a depth", async () => {
  const ctx = createContext(tmpProject());
  const run = (name: string, input: Record<string, unknown>): Promise<any> => registry.run(name, input, ctx);
  await run('new_composition', { name: 'intro' });
  await run('new_composition', { name: 'c' });
  await run('put_composition', {
    name: 'c',
    composition: {
      version: 2,
      meta: { width: 1920, height: 1080, fps: 30, duration: 6 },
      elements: [
        { id: 'title', type: 'text', props: { text: 'Hello', fontSize: 80, x: 960, y: 540 } },
        { id: 'hero', type: 'shape', props: { x: 400, y: 300, w: 200, h: 200, fill: '#ff0000', z: 100 } },
        { id: 'shot', type: 'composition', props: { composition: 'intro' } },
        { id: 'scene', type: 'composition', elements: [{ id: 'inner', type: 'text', props: { text: 'In' } }] },
        { id: 'music', type: 'audio', props: { src: 'media/none.mp3', volume: 0.8 } },
      ],
    },
  });
  const params = async (element: string, t?: number) => run('element_params', { composition: 'c', element, ...(t !== undefined ? { t } : {}) });
  const value = (a: any, name: string) => a.params.find((p: any) => p.name === name);
  const set = (element: string, input: Record<string, unknown>) => run('set_param', { composition: 'c', element, ...input });

  // a text's size keyed at two moments, then split between them with the motion unchanged
  await set('title', { name: 'fontSize', value: 80, t: 0 });
  await set('title', { name: 'fontSize', value: 160, t: 2 });
  const mid = (await params('title', 1.3)).now.fontSize;
  await set('title', { name: 'fontSize', t: 1, split: true });
  assert.deepEqual(
    value(await params('title'), 'fontSize').stops.map((s: any) => s.t),
    [0, 1, 2],
  );
  assert.ok(Math.abs((await params('title', 1.3)).now.fontSize - mid) < 1e-3);
  // tracking and weight key; the words and the alignment are set where they rest, whatever the moment
  await set('title', { name: 'letterSpacing', value: 0.1, t: 1 });
  await set('title', { name: 'fontWeight', value: 400, t: 1 });
  await set('title', { name: 'align', value: 'left', t: 1 });
  await set('title', { name: 'text', value: 'Bye', t: 1 });
  const title = await params('title');
  assert.equal(value(title, 'letterSpacing').stops.length, 1);
  assert.equal(value(title, 'fontWeight').stops.length, 1);
  assert.equal(value(title, 'align').value, 'left');
  assert.equal(value(title, 'align').stops, undefined);
  assert.equal(value(title, 'text').value, 'Bye');
  await assert.rejects(set('title', { name: 'align', value: 'up' }), /one of left, center, right/);
  assert.deepEqual(
    title.keys.map((k: any) => [k.t, Object.keys(k.values).sort().join()]),
    [
      [0, 'fontSize'],
      [1, 'fontSize,fontWeight,letterSpacing'],
      [2, 'fontSize'],
    ],
  );

  // a clip value keyed on its own; a nested composition's transform keyed like any element's
  await set('hero', { name: 'clipW', value: 0, t: 0 });
  await set('hero', { name: 'clipW', value: 200, t: 1 });
  assert.deepEqual(
    value(await params('hero'), 'clipW').stops.map((s: any) => s.v),
    [0, 200],
  );
  await set('shot', { name: 'scale', value: 1, t: 0 });
  await set('shot', { name: 'scale', value: 1.2, t: 3 });
  const doc = () => ctx.project.get('compositions', 'c') as any;
  assert.deepEqual(
    doc()
      .elements.find((e: any) => e.id === 'shot')
      .anim.map((g: any) => g.prop),
    ['scale'],
  );

  // a sound's volume curve
  await set('music', { name: 'volume', value: 0.8, t: 0 });
  await set('music', { name: 'volume', value: 0.2, t: 2 });
  assert.deepEqual(
    value(await params('music'), 'volume').stops.map((s: any) => [s.t, s.v]),
    [
      [0, 0.8],
      [2, 0.2],
    ],
  );

  // the camera: one the composition does not have yet rests centred, and a value set makes it
  const rest = await params('@camera');
  assert.equal(rest.type, 'camera');
  assert.equal(value(rest, 'x').value, 960);
  assert.equal(value(rest, 'focus').value, 0);
  await set('@camera', { name: 'x', value: 960, t: 0 });
  await set('@camera', { name: 'x', value: 1200, t: 4 });
  await set('@camera', { name: 'x', t: 2, split: true });
  assert.deepEqual(
    value(await params('@camera'), 'x').stops.map((s: any) => s.t),
    [0, 2, 4],
  );
  // focus follows an element, then pulls to a fixed depth (a number, typed as text too)
  await set('@camera', { name: 'focus', value: '@hero', t: 0 });
  await set('@camera', { name: 'focus', value: '250', t: 3 });
  const focus = value(await params('@camera'), 'focus');
  assert.deepEqual(
    focus.stops.map((s: any) => s.v),
    ['@hero', 250],
  );
  await set('@camera', { name: 'focus', value: 40 });
  assert.equal(doc().camera.props.focus, 40);
  await assert.rejects(set('@camera', { name: 'focus', value: '@nobody' }), /focus is a depth/);
  await assert.rejects(set('@camera', { name: 'fontSize', value: 3 }), /has no value "fontSize"/);
  // a composition of elements' own camera
  await set('scene@camera', { name: 'zoom', value: 1.5 });
  assert.equal(doc().elements.find((e: any) => e.id === 'scene').camera.props.zoom, 1.5);
  assert.equal(value(await params('scene@camera'), 'zoom').value, 1.5);
  await assert.rejects(params('title@camera'), /only a composition has a camera/);
});
