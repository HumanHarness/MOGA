// The values a person tunes on a code element or a component (core/params.ts, element_params, set_param): one list of
// five kinds whatever declares them, keyframes read back as stops and written back as the same segments, the moments
// they make (A, B, C), and a value set where it rests or at a keyframe without touching the others.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { keysOf, paramsOf, segmentsOf, splitBezier, stopsOf } from '../core/params.ts';
import { bezier } from '../core/core.ts';
import type { CompiledSegment } from '../core/types.ts';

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
});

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
