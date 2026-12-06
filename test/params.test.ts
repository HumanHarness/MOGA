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
import { tmpProject } from './helpers.ts';
import { keysOf, paramsOf, segmentsOf, stopsOf, withStop, withoutStop } from '../core/params.ts';
import type { CompiledSegment } from '../core/types.ts';
import { compositionNow } from '../agent/composition-index.ts';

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

test('element_params lists the values and their keyframes; set_param sets one where it rests or at a keyframe', async () => {
  const ctx = createContext(tmpProject());
  const run = (name: string, input: Record<string, unknown>): Promise<any> => registry.run(name, input, ctx);
  await run('new_composition', { name: 'c' });
  await run('add_code', { composition: 'c', id: 'cube', html: '<script>window.seek = () => {}</script>', params: PARAMS });
  const at = (input: Record<string, unknown> = {}) => run('element_params', { composition: 'c', element: 'cube', ...input });

  const before = await at();
  assert.deepEqual(
    before.params.map((p: any) => p.name),
    ['angle', 'tint', 'on', 'mode'],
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
