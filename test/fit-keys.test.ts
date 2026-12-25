// A run of a number's keyframes smoothed into fewer (core/fit-keys.ts, set_param fit): twenty keyframes of a smooth
// move fitted with three speed curves stay within a hair of the motion they replace, the kept keyframes are the run's
// own with their values, and the speed is the same on both sides of a kept keyframe.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fitStops } from '../core/fit-keys.ts';
import { sampler } from '../core/sampler.ts';
import type { Stop } from '../core/params.ts';

process.env.MOGA_HOME ??= fs.mkdtempSync(path.join(os.tmpdir(), 'moga-home-'));

const FPS = 30;
/** Twenty keyframes 0.2 s apart along a swing, joined by straight lines (as a path baked by hand). */
const swing: Stop[] = Array.from({ length: 20 }, (_, i) => ({
  t: +(i * 0.2).toFixed(3),
  v: +(200 * Math.sin(i * 0.18)).toFixed(2),
  ...(i ? { ease: 'linear' } : {}),
}));
const missed = (a: Stop[], b: Stop[], from: number, to: number) => {
  const sa = sampler(a, {}),
    sb = sampler(b, {});
  let m = 0;
  for (let f = Math.round(from * FPS); f <= Math.round(to * FPS); f++) m = Math.max(m, Math.abs(sa.numberAt(f / FPS) - sb.numberAt(f / FPS)));
  return m;
};

test('twenty keyframes fitted with three keep the motion within a hair', () => {
  const read = sampler(swing, {});
  const r = fitStops(swing, 0, 19, (t) => read.numberAt(t), FPS, { count: 3 });
  assert.equal(r.stops.length, 3);
  assert.deepEqual(r.kept[0], 0);
  assert.deepEqual(r.kept.at(-1), 19);
  for (const [k, i] of r.kept.entries()) assert.deepEqual([r.stops[k]!.t, r.stops[k]!.v], [swing[i]!.t, swing[i]!.v]);
  for (const s of r.stops.slice(1)) assert.ok(Array.isArray(s.ease) && s.ease.length === 4, JSON.stringify(s.ease));
  // what the engine draws from the new keyframes, against the old, on every frame: under 1% of how far it travels
  const m = missed(swing, r.stops, 0, swing.at(-1)!.t);
  assert.ok(Math.abs(m - r.error) < 1e-6, `${m} ${r.error}`);
  assert.ok(r.relative < 0.01, `missed by ${r.error} (${r.relative})`);
});

test('the speed is the same on both sides of a kept keyframe', () => {
  const read = sampler(swing, {});
  const speedAround = (stops: Stop[], t: number) => {
    const s = sampler(stops, {});
    const h = 1e-4;
    return [(s.numberAt(t) - s.numberAt(t - h)) / h, (s.numberAt(t + h) - s.numberAt(t)) / h];
  };
  const r = fitStops(swing, 0, 19, (t) => read.numberAt(t), FPS, { count: 4 });
  for (const k of [1, 2]) {
    const [l, rt] = speedAround(r.stops, r.stops[k]!.t);
    assert.ok(Math.abs(l! - rt!) < 0.02 * Math.max(1, Math.abs(l!)) + 2, `kept ${k}: ${l} → ${rt}`);
  }
});

test('a fitted move leaves a flat span at rest', () => {
  const stops: Stop[] = [
    { t: 0, v: 0 },
    { t: 1, v: 0, ease: 'linear' },
    { t: 2, v: 100, ease: 'linear' },
  ];
  const old = sampler(stops, {});
  const r = fitStops(stops, 0, 2, (t) => old.numberAt(t), FPS, { count: 3 });
  const fit = sampler(r.stops, {});
  assert.equal(fit.numberAt(0.99), 0);
  assert.ok(fit.numberAt(1.0001) / 0.0001 < 1);
});

test('a tolerance keeps as few as fit within it, and a run inside the keyframes leaves the rest alone', () => {
  const read = sampler(swing, {});
  const r = fitStops(swing, 0, 19, (t) => read.numberAt(t), FPS, {
    tolerance: 3,
  });
  assert.ok(r.error <= 3, String(r.error));
  assert.ok(r.stops.length < 8, String(r.stops.length));
  const part = fitStops(swing, 5, 14, (t) => read.numberAt(t), FPS, {
    count: 2,
  });
  assert.equal(part.stops.length, 20 - 8);
  assert.deepEqual(part.stops.slice(0, 6), swing.slice(0, 6));
  assert.deepEqual(part.stops.slice(7), swing.slice(15));
  assert.throws(() => fitStops(swing, 3, 4, (t) => read.numberAt(t), FPS), /at least three/);
});
