// Keyframes (core/params.ts) read back as stops and written back as the same segments, the moments they make (A, B, C),
// and a speed curve cut in two.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { keysOf, segmentsOf, splitBezier, stopsOf } from '../core/params.ts';
import { bezier } from '../core/core.ts';
import type { CompiledSegment } from '../core/types.ts';

process.env.MOGA_HOME ??= fs.mkdtempSync(path.join(os.tmpdir(), 'moga-home-'));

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
