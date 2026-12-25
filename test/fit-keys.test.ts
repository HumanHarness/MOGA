// A run of a number's keyframes smoothed into fewer (core/fit-keys.ts, set_param fit): twenty keyframes of a smooth
// move fitted with three speed curves stay within a hair of the motion they replace, the kept keyframes are the run's
// own with their values, and the speed is the same on both sides of a kept keyframe.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { registry } from '../ops/registry.ts';
import { createContext } from '../ops/context.ts';
import { jsonProject } from './helpers.ts';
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

test('set_param fit smooths a code element value in one change', async () => {
  const ctx = createContext(jsonProject());
  const run = (name: string, input: Record<string, unknown>): Promise<any> => registry.run(name, input, ctx);
  await run('new_composition', { name: 'c' });
  await run('add_code', {
    composition: 'c',
    id: 'cube',
    html: '<script>window.seek = () => {}</script>',
    params: {
      angle: { type: 'number', default: 0 },
      tint: { type: 'color', default: '#ff0000' },
    },
  });
  const key = async () => {
    for (const s of swing)
      await run('set_param', {
        composition: 'c',
        element: 'cube',
        name: 'angle',
        value: s.v,
        t: s.t,
      });
    await run('set_param', {
      composition: 'c',
      element: 'cube',
      name: 'angle',
      ts: swing.slice(1).map((s) => s.t),
      ease: 'linear',
    });
  };
  await key();
  const was = (await run('element_params', { composition: 'c', element: 'cube' })).params[0].stops as Stop[];
  assert.equal(was.length, 20);
  const r = await run('set_param', {
    composition: 'c',
    element: 'cube',
    name: 'angle',
    fit: { count: 3 },
  });
  assert.equal(r.fitted, 3);
  assert.ok(r.missed_by < 2, String(r.missed_by));
  const now = (await run('element_params', { composition: 'c', element: 'cube' })).params[0].stops as Stop[];
  assert.equal(now.length, 3);
  assert.ok(missed(was, now, 0, 3.8) < 2);
  // a run from 1 s to 3 s only
  await key();
  const p = await run('set_param', {
    composition: 'c',
    element: 'cube',
    name: 'angle',
    fit: { from: 1, to: 3, count: 2 },
  });
  assert.equal(p.fitted, 2);
  const after = (await run('element_params', { composition: 'c', element: 'cube' })).params[0].stops as Stop[];
  assert.equal(after.length, 20 - 9);
  await assert.rejects(
    run('set_param', {
      composition: 'c',
      element: 'cube',
      name: 'angle',
      fit: { from: 1.1 },
    }),
    /no keyframe at 1.1s/,
  );
  await assert.rejects(
    run('set_param', {
      composition: 'c',
      element: 'cube',
      name: 'tint',
      fit: {},
    }),
    /only a number/,
  );
});

test('native video transform tracks share the editor and fit only the selected range', async () => {
  const ctx = createContext(jsonProject());
  const run = (name: string, input: Record<string, unknown>): Promise<any> => registry.run(name, input, ctx);
  await run('put_composition', {
    name: 'shot',
    composition: { version: 2, meta: { fps: FPS, duration: 4 }, elements: [{ id: 'clip', type: 'video', props: { src: 'media/take.mp4' } }] },
  });
  await run('edit_elements', {
    composition: 'shot',
    elements: [{ element: 'clip', keyframes: { x: swing, y: swing, z: swing, scale: swing.map((s) => ({ ...s, v: 1 + Number(s.v) / 1000 })) } }],
  });
  const params = () => run('element_params', { composition: 'shot', element: 'clip' });
  const original = await params();
  for (const name of ['x', 'y', 'z', 'scale']) assert.equal(original.params.find((p: any) => p.name === name).stops.length, 20);
  const before = ctx.project.get('compositions', 'shot') as any;
  const r = await run('set_param', { composition: 'shot', element: 'clip', name: 'x', fit: { from: 1, to: 3, count: 3 } });
  assert.equal(r.fitted, 3);
  const after = ctx.project.get('compositions', 'shot') as any;
  const outside = (d: any) => d.elements[0].anim.filter((s: any) => s.prop !== 'x' || s.at < 1 || s.at >= 3);
  assert.deepEqual(outside(after), outside(before));
  const edited = await params();
  const track = (info: any, name: string) => info.params.find((p: any) => p.name === name).stops as Stop[];
  assert.equal(track(edited, 'x').length, 12);
  assert.deepEqual(track(original, 'y'), track(edited, 'y'));
  const error = missed(track(original, 'x'), track(edited, 'x'), 1, 3);
  assert.ok(error < 2, String(error));
});

test('fit reaches audio volume and camera zoom without treating them as painted elements', async () => {
  const ctx = createContext(jsonProject());
  const run = (name: string, input: Record<string, unknown>): Promise<any> => registry.run(name, input, ctx);
  await run('put_composition', {
    name: 'shot',
    composition: { version: 2, meta: { fps: FPS, duration: 4 }, elements: [{ id: 'sound', type: 'audio', props: { src: 'media/take.wav' } }] },
  });
  await run('edit_elements', {
    composition: 'shot',
    elements: [
      { element: 'sound', keyframes: { volume: swing.map((s) => ({ ...s, v: 0.5 + Number(s.v) / 1000 })) } },
      { element: '@camera', keyframes: { zoom: swing.map((s) => ({ ...s, v: 1 + Number(s.v) / 1000 })) } },
    ],
  });
  for (const [element, name] of [
    ['sound', 'volume'],
    ['@camera', 'zoom'],
  ]) {
    const q = { composition: 'shot', element };
    assert.equal((await run('element_params', q)).params.find((p: any) => p.name === name).stops.length, 20);
    assert.equal((await run('set_param', { ...q, name, fit: { count: 3 } })).fitted, 3);
    assert.equal((await run('element_params', q)).params.find((p: any) => p.name === name).stops.length, 3);
  }
});

test('a held range may be fitted, but explicit jumps and impossible tolerance leave the document untouched', async () => {
  const ctx = createContext(jsonProject());
  const run = (name: string, input: Record<string, unknown>): Promise<any> => registry.run(name, input, ctx);
  await run('put_composition', {
    name: 'shot',
    composition: {
      version: 2,
      meta: { fps: FPS, duration: 4 },
      elements: [
        {
          id: 'clip',
          type: 'video',
          props: { src: 'media/take.mp4', x: 0 },
          anim: [
            { prop: 'x', at: 0, dur: 1, from: 0, to: 10, ease: 'linear' },
            { prop: 'x', at: 1, dur: 1, from: 40, to: 50, ease: 'linear' },
            { prop: 'x', at: 2, dur: 1, from: 50, to: 60, ease: 'linear' },
          ],
        },
      ],
    },
  });
  const req = { composition: 'shot', element: 'clip', name: 'x' };
  const snapshot = () => JSON.stringify(ctx.project.get('compositions', 'shot'));
  let was = snapshot();
  await assert.rejects(run('set_param', { ...req, fit: { count: 2 } }), /jumps at 1s/);
  assert.equal(snapshot(), was);
  assert.equal((await run('set_param', { ...req, fit: { from: 1, to: 3, count: 2 } })).fitted, 2);
  await run('edit_elements', {
    composition: 'shot',
    elements: [
      {
        element: 'clip',
        keyframes: {
          x: [
            { t: 0, v: 0 },
            { t: 1, v: 10, ease: 'steps(3)' },
            { t: 2, v: 20, ease: 'linear' },
          ],
        },
      },
    ],
  });
  was = snapshot();
  await assert.rejects(run('set_param', { ...req, fit: { count: 2 } }), /stepped ease/);
  assert.equal(snapshot(), was);
  await run('edit_elements', { composition: 'shot', elements: [{ element: 'clip', keyframes: { x: swing } }] });
  was = snapshot();
  await assert.rejects(run('set_param', { ...req, fit: { tolerance: 1e-12 } }), /within tolerance/);
  assert.equal(snapshot(), was);
});
