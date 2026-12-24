// The values a person tunes on a code element or a component (core/params.ts, element_params, set_param): one list of
// five kinds whatever declares them, keyframes read back as stops and written back as the same segments, the moments
// they make (A, B, C), and a value set where it rests or at a keyframe without touching the others.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { registry } from '../ops/registry.ts';
import { createContext } from '../ops/context.ts';
import { seedComponent, jsonProject } from './helpers.ts';
import { keysOf, paramsOf, segmentsOf, splitBezier, splitStop, stopsOf, withStop, withoutStop, type Stop } from '../core/params.ts';
import { bezier, keyedAt, mixValue } from '../core/core.ts';
import type { CompiledSegment } from '../core/types.ts';
import { compositionNow } from '../agent/composition-index.ts';
import { patchJson } from './patch-json.ts';

process.env.MOGA_HOME ??= fs.mkdtempSync(path.join(os.tmpdir(), 'moga-home-'));

const PARAMS = {
  angle: { type: 'number', label: '角度', min: 0, max: 360, unit: '°', default: 30 },
  tint: { type: 'color', label: '颜色', default: '{md.sys.color.primary}' },
  on: { type: 'boolean', label: '开', default: true },
  mode: { type: 'choice', label: '模式', options: ['a', 'b'], default: 'a' },
};

test("a code element's params and a component's props are one list of five kinds", () => {
  const code = paramsOf('code', { params: PARAMS, 'param:angle': 45 });
  assert.deepEqual(
    code.map((p) => [p.name, p.prop, p.label, p.type, p.value, p.keyable]),
    [
      ['angle', 'param:angle', '角度', 'number', 45, true],
      ['tint', 'param:tint', '颜色', 'color', '{md.sys.color.primary}', true],
      ['on', 'param:on', '开', 'boolean', true, false],
      ['mode', 'param:mode', '模式', 'choice', 'a', false],
    ],
  );
  assert.equal(code[0]!.unit, '°');
  const schema = {
    properties: {
      progress: { type: 'number' as const, title: '进度', minimum: 0, maximum: 1, multipleOf: 0.01, default: 0, 'x-m3e-animatable': true },
      color: { type: 'string' as const, default: '{md.sys.color.tertiary}' },
      label: { type: 'string' as const, default: 'Hi', 'x-m3e-text': true },
      kind: { type: 'string' as const, enum: ['pill', 'card'], default: 'pill' },
      items: { type: 'array' as const, default: [] },
    },
  };
  const comp = paramsOf('component', { attrs: { progress: 0.2 }, 'attr:kind': 'card' }, schema);
  assert.deepEqual(
    comp.map((p) => [p.name, p.prop, p.label, p.type, p.value, p.keyable]),
    [
      ['progress', 'attr:progress', '进度', 'number', 0.2, true],
      ['color', 'attr:color', 'color', 'color', '{md.sys.color.tertiary}', false],
      ['label', 'attr:label', 'label', 'text', 'Hi', false],
      ['kind', 'attr:kind', 'kind', 'choice', 'card', false],
    ],
  );
  assert.equal(comp[0]!.step, 0.01);
  assert.deepEqual(paramsOf('text', { text: 'x' }), []);
});

test("a component's params carry the part of the picture they change; those without one are the one group of the rest", () => {
  const schema = {
    properties: {
      line1: { type: 'string' as const, default: 'A', 'x-moga-group': '标题' },
      line2: { type: 'string' as const, default: 'B', 'x-moga-group': ' 标题 ' },
      note: { type: 'string' as const, default: '', 'x-moga-group': '注释' },
      scale: { type: 'number' as const, default: 1 },
      blank: { type: 'boolean' as const, default: false, 'x-moga-group': '' },
    },
  };
  assert.deepEqual(
    paramsOf('component', {}, schema).map((p) => [p.name, p.group]),
    [
      ['line1', '标题'],
      ['line2', '标题'],
      ['note', '注释'],
      ['scale', undefined],
      ['blank', undefined],
    ],
  );
  assert.ok(!('group' in paramsOf('component', {}, schema)[3]!));
  assert.ok(paramsOf('code', { params: PARAMS }).every((p) => !('group' in p)));
});

test('element_params answers each component param with its group', async () => {
  const ctx = createContext(jsonProject());
  const run = (name: string, input: Record<string, unknown>): Promise<any> => registry.run(name, input, ctx);
  const code = 'export default class extends HTMLElement { renderAt(t, props) { this.textContent = props.title; } }';
  const properties = {
    title: { type: 'string', default: 'Hi', 'x-moga-group': '标题' },
    note: { type: 'string', default: '', 'x-moga-group': '注释' },
    scale: { type: 'number', default: 1, minimum: 0.5, maximum: 2, 'x-m3e-animatable': true },
  };
  seedComponent(ctx.project.dir, { tag: 'x-title', code, schema: { title: 'Title', description: 'A title', properties } });
  await run('new_composition', { name: 'c' });
  await patchJson(run, {
    name: 'c',
    patch: [{ op: 'add', path: '/elements/-', value: { id: 't', type: 'component', props: { tag: 'x-title', x: 0, y: 0, w: 400, h: 200 } } }],
  });
  const r = await run('element_params', { composition: 'c', element: 't' });
  assert.equal(r.tag, 'x-title');
  assert.deepEqual(
    r.params.map((p: any) => [p.name, p.prop, p.group]),
    [
      ['title', 'attr:title', '标题'],
      ['note', 'attr:note', '注释'],
      ['scale', 'attr:scale', undefined],
      // The component's scale keeps its name; the layer transform remains separately addressable.
      ['anchorX', 'anchorX', 'transform'],
      ['anchorY', 'anchorY', 'transform'],
      ['x', 'x', 'transform'],
      ['y', 'y', 'transform'],
      ['transform:scale', 'scale', 'transform'],
      ['rotate', 'rotate', 'transform'],
      ['opacity', 'opacity', 'transform'],
    ],
  );
});

test('an agent can read and key a flat inline composition on its own clock', async () => {
  const ctx = createContext(jsonProject());
  const run = (name: string, input: Record<string, unknown>): Promise<any> => registry.run(name, input, ctx);
  const composition = 'film';
  const world = { composition, element: 'world' };
  const child = { id: 'title', type: 'text', props: { text: 'Hi' } };
  await run('put_composition', {
    name: composition,
    composition: {
      version: 2,
      meta: { width: 320, height: 180, fps: 24, duration: 5 },
      elements: [
        { id: 'world', type: 'composition', start: 1, end: 4, elements: [child] },
        { id: 'space', type: 'composition', space: 'shared', elements: [] },
      ],
    },
  });
  const get = () => ctx.project.compiled({ composition }).groups.find((g) => g.id === 'world')!;
  assert.equal(get().transform, undefined);
  const { params, now, start, end } = await run('element_params', { ...world, t: 0 });
  assert.deepEqual([start, end], [1, 4]);
  assert.deepEqual(
    params.map((p: { name: string }) => p.name),
    ['anchorX', 'anchorY', 'x', 'y', 'scale', 'rotate', 'opacity'],
  );
  assert.deepEqual(now, { anchorX: 160, anchorY: 90, x: 160, y: 90, scale: 1, rotate: 0, opacity: 1 });
  await run('set_param', { ...world, name: 'anchorX', value: 0 });
  await run('edit_elements', {
    composition,
    elements: [
      {
        element: 'world',
        keyframes: {
          rotate: [
            { t: 0, v: 0 },
            { t: 2, v: 90, ease: 'linear' },
          ],
        },
      },
    ],
  });
  await run('set_param', { ...world, name: 'anchorY', t: 0, value: 20 });
  await run('set_param', { ...world, name: 'anchorY', t: 2, value: 40, ease: 'linear' });
  const changed = await run('element_params', { ...world, t: 1 });
  assert.deepEqual(changed.now, { ...now, anchorX: 0, anchorY: 30, rotate: 45 });
  assert.equal(get().transform?.startFrame, 24);
  assert.deepEqual((await run('get_composition', { name: composition })).elements[0].elements, [child]);
  const title = { composition, element: 'title' };
  const auto = await run('element_params', { ...title, t: 0 });
  assert.equal(auto.now.anchorX, null);
  await run('edit_elements', {
    composition,
    elements: [
      {
        element: 'title',
        keyframes: {
          w: [
            { t: 0, v: 40 },
            { t: 1, v: 80, ease: 'linear' },
          ],
        },
      },
    ],
  });
  assert.equal((await run('element_params', { ...title, t: 0.5 })).now.anchorX, 30);
  await run('new_composition', { name: 'shot', width: 200, height: 100 });
  await run('nest_composition', { composition, nested: 'shot', id: 'instance', w: 120, h: 80 });
  const instance = { composition, element: 'instance' };
  const nested = await run('element_params', { ...instance, t: 0 });
  assert.deepEqual([nested.now.anchorX, nested.now.anchorY], [60, 40]);
  assert.ok(nested.params.some((p: { name: string }) => p.name === 'rate'));
  await run('set_param', { ...instance, name: 'anchorX', value: -12, t: 0 });
  assert.equal((await run('element_params', { ...instance, t: 0 })).now.anchorX, -12);
  assert.deepEqual((await run('get_composition', { name: 'shot' })).elements, []);
  await assert.rejects(run('element_params', { composition, element: 'space' }), /shares the parent depth space/);
  await assert.rejects(run('edit_elements', { composition, elements: [{ element: 'space', props: { rotate: 12 } }] }), /shared composition/);
});

test('stops read back from the segments they write, and the moments they make', () => {
  const stops = [
    { t: 0, v: 0 },
    { t: 1, v: 90, ease: [0.2, 0, 0, 1] },
    { t: 2, v: 45, ease: [0.3, 0, 0, 1] },
  ];
  const segs = segmentsOf('param:angle', stops).map((s) => ({ ...s, at: Number(s.at) }) as CompiledSegment);
  assert.deepEqual(stopsOf(segs, 30, 30, {}), stops);
  assert.deepEqual(keysOf({ angle: stops, tint: [{ t: 1, v: '#fff' }] }, 30), [
    { t: 0, values: { angle: 0 } },
    { t: 1, values: { angle: 90, tint: '#fff' } },
    { t: 2, values: { angle: 45 } },
  ]);
  // a keyframe set at a moment that has one takes it; anywhere else one goes in, eased as the one after it
  assert.deepEqual(withStop(stops, 1, 100, 30)[1], { t: 1, v: 100, ease: [0.2, 0, 0, 1] });
  assert.deepEqual(withStop(stops, 1.5, 70, 30)[2], { t: 1.5, v: 70, ease: [0.3, 0, 0, 1] });
  assert.deepEqual(
    withoutStop(stops, 1, 30).map((s) => s.t),
    [0, 2],
  );
});

test('camera property order survives edits to a keyframe and its resting value', async () => {
  const ctx = createContext(jsonProject());
  const target = { composition: 'c', element: '@camera' };
  const run = (name: string, input: Record<string, unknown>): Promise<any> => registry.run(name, input, ctx);
  await run('put_composition', {
    name: 'c',
    composition: {
      version: 2,
      meta: { width: 320, height: 180, fps: 30, duration: 3 },
      elements: [],
      camera: { props: { x: 160, y: 90, zoom: 1 }, anim: ['x', 'y', 'zoom'].map((prop) => ({ prop, at: 0, from: 1, to: 2, dur: 1 })) },
    },
  });
  const names = async () => (await run('element_params', target)).params.map((p: { name: string }) => p.name);
  const before = await names();
  assert.equal(before.length, 3);
  await run('set_param', { ...target, name: 'x', t: 1, value: 12 });
  assert.deepEqual(await names(), before);
  await run('set_param', { ...target, name: 'y', value: 75 });
  assert.deepEqual(await names(), before);
});

test('element_params lists the values and their keyframes; set_param sets one where it rests or at a keyframe', async () => {
  const ctx = createContext(jsonProject());
  const run = (name: string, input: Record<string, unknown>): Promise<any> => registry.run(name, input, ctx);
  await run('new_composition', { name: 'c' });
  await run('add_code', { composition: 'c', id: 'cube', html: '<script>window.seek = () => {}</script>', params: PARAMS });
  const at = (input: Record<string, unknown> = {}) => run('element_params', { composition: 'c', element: 'cube', ...input });

  const before = await at();
  assert.deepEqual(
    before.params.map((p: any) => p.name),
    ['angle', 'tint', 'on', 'mode', 'anchorX', 'anchorY', 'x', 'y', 'scale', 'rotate', 'opacity'],
  );
  assert.deepEqual(before.keys, []);

  // where it rests
  await run('set_param', { composition: 'c', element: 'cube', name: 'angle', value: 50 });
  assert.equal((await at()).params[0].value, 50);
  // keyframes, one moment at a time: the first starts them and holds, the others go in between
  for (const [t, v] of [
    [0, 50],
    [2, 180],
    [1, 90],
    [1, 100],
  ] as const)
    await run('set_param', { composition: 'c', element: 'cube', name: 'angle', value: v, t });
  const keyed = await at({ t: 1 });
  assert.deepEqual(
    keyed.keys.map((k: any) => [k.t, k.values.angle]),
    [
      [0, 50],
      [1, 100],
      [2, 180],
    ],
  );
  assert.equal(keyed.now.angle, 100);
  // another value keyed on its own: the angle's keyframes stay as they were
  await run('set_param', { composition: 'c', element: 'cube', name: 'tint', value: '#ff0000', t: 1 });
  const both = await at();
  assert.deepEqual(both.params[0].stops, keyed.params[0].stops);
  assert.deepEqual(both.keys[1].values, { angle: 100, tint: '#ff0000' });
  // the agent's index of the composition says the values and their keyframes, so what a person set shows as changed
  assert.match(compositionNow(ctx.project, 'c'), /values:\{[^}]*angle 0s=50,1s=100,2s=180; tint 1s="#ff0000"/);
  // a keyframe moved, and the curve into one changed; several values' keyframes at one moment move together
  await run('set_param', { composition: 'c', element: 'cube', name: 'angle', t: 2, to: 2.5 });
  await run('set_param', { composition: 'c', element: 'cube', name: 'angle', t: 2.5, ease: 'linear' });
  assert.deepEqual(
    (await at()).params[0].stops.map((s: any) => [s.t, s.v, s.ease]),
    [
      [0, 50, undefined],
      [1, 100, [0.2, 0, 0, 1]],
      [2.5, 180, 'linear'],
    ],
  );
  await run('set_param', { composition: 'c', element: 'cube', names: ['angle', 'tint'], t: 1, to: 1.5 });
  assert.deepEqual(
    (await at()).keys.map((k: any) => [k.t, Object.keys(k.values).sort().join()]),
    [
      [0, 'angle'],
      [1.5, 'angle,tint'],
      [2.5, 'angle'],
    ],
  );
  await run('set_param', { composition: 'c', element: 'cube', names: ['angle', 'tint'], t: 1.5, to: 1 });
  // several keyframes eased the same in one change (the curve area's handles and presets): a spring by feel, a named
  // curve, a speed curve, each kept as written
  for (const ease of [{ bounce: 0.3, dur: 0.6 }, 'outBack(1.7)', [0.2, 0.8, 0.533, 1.133]]) {
    await run('set_param', { composition: 'c', element: 'cube', name: 'angle', ts: [1, 2.5], ease });
    assert.deepEqual(
      (await at()).params[0].stops.map((s: any) => s.ease),
      [undefined, ease, ease],
    );
  }
  await assert.rejects(run('set_param', { composition: 'c', element: 'cube', name: 'angle', ts: [1], remove: true }), /give ease alone/);
  // a keyframe taken away
  await run('set_param', { composition: 'c', element: 'cube', name: 'angle', t: 1, remove: true });
  assert.deepEqual(
    (await at()).params[0].stops.map((s: any) => s.t),
    [0, 2.5],
  );
  // a value that cannot move is set where it rests, at any moment; a choice takes only its options
  await run('set_param', { composition: 'c', element: 'cube', name: 'mode', value: 'b', t: 1 });
  assert.equal((await at()).params[3].value, 'b');
  await assert.rejects(run('set_param', { composition: 'c', element: 'cube', name: 'mode', value: 'z' }), /one of a, b/);
  await assert.rejects(run('set_param', { composition: 'c', element: 'cube', name: 'speed', value: 1 }), /has no value "speed"/);
});

// a stretch cut in two by a new keyframe draws the same motion: sampled every millisecond before and after
const TOKENS = {};
const sample = (stops: Stop[], from: number, to: number) => {
  const segs = segmentsOf('param:x', stops) as CompiledSegment[];
  const out: number[] = [];
  for (let t = from; t <= to + 1e-9; t += 0.001) out.push(Number(keyedAt(segs, 0, t, TOKENS, 'light')));
  return out;
};
const worst = (a: number[], b: number[]) => Math.max(...a.map((v, i) => Math.abs(v - b[i]!)));
const mix = (a: unknown, b: unknown, p: number) => mixValue(a as never, b as never, p, TOKENS);

test('a speed curve cut at any moment: its two halves, renormalised, draw the same curve', () => {
  for (const curve of [
    [0.2, 0, 0, 1],
    [0.05, 0.7, 0.1, 1],
    [0.3, 0, 1, 1],
    [0.34, 1.56, 0.64, 1],
    [0.5, 0, 0.5, 1],
  ] as [number, number, number, number][])
    for (const u of [0.1, 0.33, 0.5, 0.8]) {
      const { p, left, right } = splitBezier(curve, u);
      assert.ok(Math.abs(p - bezier(u, curve)) < 1e-9);
      for (let k = 0; k <= 200; k++) {
        const w = k / 200;
        const whole = bezier(w, curve);
        const half = w <= u ? p * bezier(w / u, left) : p + (1 - p) * bezier((w - u) / (1 - u), right);
        assert.ok(Math.abs(whole - half) < 1e-4, `${curve} at ${u}: ${w} ${whole} ${half}`);
      }
      // each half is a speed curve: its time handles inside 0–1
      for (const x of [left[0], left[2], right[0], right[2]]) assert.ok(x >= -1e-9 && x <= 1 + 1e-9);
    }
});

test('a keyframe added between two keeps the motion: a speed curve or linear cut exactly, a spring passed on', () => {
  const fps = 30;
  const stops: Stop[] = [
    { t: 0, v: -140 },
    { t: 1.5, v: 60, ease: [0.2, 0, 0, 1] },
    { t: 3, v: 0, ease: 'linear' },
    { t: 4, v: 30, ease: '{md.sys.motion.spring.standard.spatial.default}' },
  ];
  const before = sample(stops, 0, 3);
  // in the speed curve, at 0.7 s; then in the linear stretch, at 2.2 s
  const once = splitStop(stops, 0.7, fps, mix, 0);
  assert.equal(once.length, 5);
  assert.deepEqual(once[1]!.t, 0.7);
  assert.ok(Array.isArray(once[1]!.ease) && Array.isArray(once[2]!.ease));
  assert.ok(worst(before, sample(once, 0, 3)) < 1e-4);
  const twice = splitStop(once, 2.2, fps, mix, 0);
  assert.equal(twice[3]!.ease, 'linear');
  assert.ok(worst(before, sample(twice, 0, 3)) < 1e-4);
  // the value there is where the curve was
  assert.ok(Math.abs(Number(once[1]!.v) - (-140 + 200 * bezier(0.7 / 1.5, [0.2, 0, 0, 1]))) < 1e-4);
  // a spring cannot be cut: the new keyframe takes the value there and the same curve, the one after keeps its own
  const sprung = splitStop(stops, 3.5, fps, mix, 12);
  assert.deepEqual(sprung[3], { t: 3.5, v: 12, ease: '{md.sys.motion.spring.standard.spatial.default}' });
  assert.deepEqual(sprung[4], stops[3]);
  // before the first or after the last, it holds the value there; where a keyframe already is, nothing changes
  assert.deepEqual(splitStop(stops, 4.5, fps, mix, 30).at(-1)!.v, 30);
  assert.equal(splitStop(stops, 1.5, fps, mix, 0), stops);
  // colours mix as a keyframe draws them
  const tint = splitStop(
    [
      { t: 0, v: '#000000' },
      { t: 1, v: '#ffffff', ease: 'linear' },
    ],
    0.5,
    fps,
    mix,
    '',
  );
  assert.match(String(tint[1]!.v), /^#(7f|80){3}$/i);
});

test('set_param split adds a keyframe at a moment with the motion unchanged', async () => {
  const ctx = createContext(jsonProject());
  const run = (name: string, input: Record<string, unknown>): Promise<any> => registry.run(name, input, ctx);
  await run('new_composition', { name: 'c' });
  await run('add_code', { composition: 'c', id: 'cube', html: '<script>window.seek = () => {}</script>', params: PARAMS });
  for (const [t, v] of [
    [0, 0],
    [2, 180],
  ] as const)
    await run('set_param', { composition: 'c', element: 'cube', name: 'angle', value: v, t });
  const now = async (t: number) => (await run('element_params', { composition: 'c', element: 'cube', t })).now.angle as number;
  const ts = [0.2, 0.5, 0.9, 1.3, 1.8];
  const before = await Promise.all(ts.map(now));
  await run('set_param', { composition: 'c', element: 'cube', name: 'angle', t: 0.8, split: true });
  const after = await run('element_params', { composition: 'c', element: 'cube' });
  assert.deepEqual(
    after.params[0].stops.map((s: any) => s.t),
    [0, 0.8, 2],
  );
  const again = await Promise.all(ts.map(now));
  for (let k = 0; k < ts.length; k++) assert.ok(Math.abs(before[k]! - again[k]!) < 1e-3, `${ts[k]}: ${before[k]} ${again[k]}`);
  await assert.rejects(run('set_param', { composition: 'c', element: 'cube', name: 'angle', t: 1, split: true, value: 3 }), /split takes no value/);
});

test('element_params says which adjustment elements grade an element: after it in its group, or after a group it is in', async () => {
  const ctx = createContext(jsonProject());
  const run = (name: string, input: Record<string, unknown>): Promise<any> => registry.run(name, input, ctx);
  await run('put_composition', {
    name: 'c',
    composition: {
      version: 2,
      meta: { width: 640, height: 360, fps: 30, duration: 4 },
      elements: [
        { id: 'w', type: 'composition', start: 0, end: 4, elements: [{ id: 'cube', type: 'rect', start: 0, end: 4, props: { w: 10, h: 10 } }] },
        { id: 'side', type: 'rect', start: 0, end: 4, props: { w: 10, h: 10 } },
      ],
    },
  });
  await run('add_code', { composition: 'c', into: 'w', id: 'dial', html: '<script>window.seek = () => {}</script>', params: PARAMS });
  const graded = async (element: string) => (await run('element_params', { composition: 'c', element })).graded?.map((g: { id: string }) => g.id);
  assert.equal(await graded('dial'), undefined);
  await run('add_adjustment', { composition: 'c', into: 'w', id: 'inner', saturation: 0 });
  await run('add_adjustment', { composition: 'c', id: 'outer', saturation: 0.5 });
  // dial was added before inner in w; w is drawn before outer
  assert.deepEqual(await graded('dial'), ['inner', 'outer']);
  // an element drawn after a grade is not graded by it
  await run('add_code', { composition: 'c', into: 'w', id: 'over', html: '<script>window.seek = () => {}</script>', params: PARAMS });
  assert.deepEqual(await graded('over'), ['outer']);
});

test('set_param takes a colour look by its media id, as edit_elements and the document name it', async () => {
  const ctx = createContext(jsonProject());
  const run = (name: string, input: Record<string, unknown>): Promise<any> => registry.run(name, input, ctx);
  await run('new_composition', { name: 'c' });
  await run('add_adjustment', { composition: 'c', id: 'grade', saturation: 0.4 });
  const cube = 'LUT_3D_SIZE 2\n' + [0, 1].flatMap((b) => [0, 1].flatMap((g) => [0, 1].map((r) => `${r} ${g} ${b}`))).join('\n') + '\n';
  const looks = [];
  for (const n of ['warm', 'indigo']) looks.push(await run('import_file', { name: `${n}.cube`, data: Buffer.from(`# ${n}\n${cube}`).toString('base64') }));
  const [warm, indigo] = looks.map((l: { id: string }) => `media:${l.id}`);
  await run('edit_elements', { composition: 'c', elements: [{ element: 'grade', props: { lut: warm } }] });
  // the other look, by its id: as a document names it once the file is in the media table
  await run('set_param', { composition: 'c', element: 'grade', name: 'lut', value: indigo });
  assert.equal(ctx.project.get('compositions', 'c').elements!.find((e) => e.id === 'grade')!.props?.lut, indigo);
  await assert.rejects(run('set_param', { composition: 'c', element: 'grade', name: 'lut', value: 'media:nope' }), /is one of/);
  // one filed elsewhere under media/ is still a colour look, by its id or its path
  await run('move_media', { media: warm, to: 'media/looks/' });
  await run('set_param', { composition: 'c', element: 'grade', name: 'lut', value: warm });
  await run('set_param', { composition: 'c', element: 'grade', name: 'lut', value: '/media/looks/warm.cube' });
  await assert.rejects(run('set_param', { composition: 'c', element: 'grade', name: 'lut', value: '/media/looks/nope.cube' }), /is one of/);
  // by its id when it was moved by hand, or is gone for now (missing_media lists it), as edit_elements takes it
  fs.renameSync(path.join(ctx.project.dir, 'media/looks/warm.cube'), path.join(ctx.project.dir, 'media/warm-moved.cube'));
  await run('set_param', { composition: 'c', element: 'grade', name: 'lut', value: indigo });
  await run('set_param', { composition: 'c', element: 'grade', name: 'lut', value: warm });
  fs.rmSync(path.join(ctx.project.dir, 'media/warm-moved.cube'));
  await run('set_param', { composition: 'c', element: 'grade', name: 'lut', value: '' });
  await run('set_param', { composition: 'c', element: 'grade', name: 'lut', value: warm });
  assert.equal(ctx.project.get('compositions', 'c').elements!.find((e) => e.id === 'grade')!.props?.lut, warm);
});

test("an adjustment element's grade is its values: tuned where it rests and keyframed like any other", async () => {
  const ctx = createContext(jsonProject());
  const run = (name: string, input: Record<string, unknown>): Promise<any> => registry.run(name, input, ctx);
  await run('new_composition', { name: 'c' });
  await run('add_adjustment', { composition: 'c', id: 'grade', saturation: 0.4 });
  const at = () => run('element_params', { composition: 'c', element: 'grade' });
  const r = await at();
  // no LUT, no LUT strength
  assert.deepEqual(
    r.params.map((p: { name: string }) => p.name),
    ['lut', 'opacity', 'exposure', 'contrast', 'saturation', 'temperature', 'tint'],
  );
  const sat = r.params.find((p: { name: string }) => p.name === 'saturation');
  assert.deepEqual([sat.prop, sat.type, sat.min, sat.max, sat.value, sat.keyable], ['saturation', 'number', 0, 2, 0.4, true]);
  assert.equal(r.params.find((p: { name: string }) => p.name === 'opacity').value, 1);
  // its LUT is a choice among the project's colour looks, none first; picking one adds its strength
  const cube = 'LUT_3D_SIZE 2\n' + [0, 1].flatMap((b) => [0, 1].flatMap((g) => [0, 1].map((r) => `${r} ${g} ${b}`))).join('\n') + '\n';
  fs.mkdirSync(path.join(ctx.project.dir, 'media', 'luts'), { recursive: true });
  for (const n of ['warm', 'indigo']) fs.writeFileSync(path.join(ctx.project.dir, 'media', 'luts', `${n}.cube`), cube);
  const lut = (await at()).params.find((p: { name: string }) => p.name === 'lut');
  assert.deepEqual([lut.type, lut.value, lut.keyable, lut.options], ['choice', '', false, ['', '/media/luts/indigo.cube', '/media/luts/warm.cube']]);
  await run('set_param', { composition: 'c', element: 'grade', name: 'lut', value: '/media/luts/warm.cube' });
  const looked = await at();
  assert.equal(looked.params.find((p: { name: string }) => p.name === 'lut').value, '/media/luts/warm.cube');
  assert.equal(looked.params.find((p: { name: string }) => p.name === 'lutMix').value, 1);
  await assert.rejects(run('set_param', { composition: 'c', element: 'grade', name: 'lut', value: '/media/luts/nope.cube' }));
  // set where it rests, then keyframed at two moments
  await run('set_param', { composition: 'c', element: 'grade', name: 'exposure', value: 0.5 });
  await run('set_param', { composition: 'c', element: 'grade', name: 'saturation', value: 0, t: 0 });
  await run('set_param', { composition: 'c', element: 'grade', name: 'saturation', value: 1, t: 1 });
  const after = await at();
  assert.equal(after.params.find((p: { name: string }) => p.name === 'exposure').value, 0.5);
  assert.deepEqual(
    after.params.find((p: { name: string }) => p.name === 'saturation').stops.map((s: { t: number; v: number }) => [s.t, s.v]),
    [
      [0, 0],
      [1, 1],
    ],
  );
});
