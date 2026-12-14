import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { performanceKeys, type PerformanceInput } from '../core/performance-keys.ts';
import { registry } from '../ops/registry.ts';
import { createContext } from '../ops/context.ts';
import { compileTsx, tsxProps } from '../ops/tsx-compile.ts';
import { checkTsx } from '../ops/tsx-parse.ts';
import { REPO, tmpProject } from './helpers.ts';

const stroke: PerformanceInput['takes'][number] = {
  from: 0,
  to: 1000,
  points: [
    { ms: 0, kind: 'down', x: 0, y: 0, pressure: 0.25 },
    { ms: 500, kind: 'move', x: 1, y: 0, pressure: 0.75 },
    { ms: 500.25, kind: 'up', x: 1, y: 0 },
    { ms: 750, kind: 'down', x: 0, y: 1, pressure: 1 },
  ],
};

test('rests, sub-frame releases and the next press all survive a change of range', () => {
  const input = { takes: [stroke] };
  assert.equal(
    performanceKeys({ ...input, channel: 'x', low: 120, high: 0 }).value,
    '{[{at: 0, value: 120}, {at: 0.4, value: 120}, {at: 0.5, value: 0}, {at: 0.50025, value: 0}, {at: 0.75, value: 120, ease: "hold"}]}',
  );
  assert.match(performanceKeys({ ...input, channel: 'pressure' }).value, /at: 0.50025, value: 0, ease: "hold"/);
  assert.match(performanceKeys({ ...input, channel: 'pressed' }).value, /at: 0.50025, value: 0, ease: "hold".*at: 0.75, value: 1, ease: "hold"/);
});

test('a retake cutting a move pins both sides, restores the previous take exactly and leaves the original intact', () => {
  const original = structuredClone(stroke);
  const retake: typeof stroke = {
    from: 425,
    to: 475,
    points: [
      { ms: 425, kind: 'down', x: 1, y: 0 },
      { ms: 475, kind: 'move', x: 0, y: 1 },
    ],
  };
  const { value } = performanceKeys({ takes: [stroke, retake], channel: 'x' });
  assert.equal(
    value,
    '{[{at: 0, value: 0}, {at: 0.4, value: 0}, {at: 0.425, value: 0.25}, {at: 0.425, value: 1, ease: "hold"}, {at: 0.475, value: 0}, {at: 0.475, value: 0.75, ease: "hold"}, {at: 0.5, value: 1}, {at: 0.50025, value: 1}, {at: 0.75, value: 0, ease: "hold"}]}',
  );
  assert.deepEqual(stroke, original);
});

test('MIDI steps handle ties, overlapping takes and a retake through the last instant', () => {
  const cc = (ms: number, value: number) => ({ ms, kind: 'cc' as const, value });
  const takes = [
    { from: 0, to: 500, points: [cc(0, 1), cc(0, 2), cc(250, 8), cc(500, 11)] },
    { from: 100, to: 450, points: [cc(100, 3), cc(200, 5)] },
    { from: 200, to: 500, points: [cc(200, 4), cc(500, 127)] },
  ];
  assert.equal(
    performanceKeys({ takes, channel: 'cc', high: 127 }).value,
    '{[{at: 0, value: 2}, {at: 0.1, value: 3, ease: "hold"}, {at: 0.2, value: 4, ease: "hold"}, {at: 0.5, value: 127, ease: "hold"}]}',
  );
});

test('the operation returns a complete attribute value that survives a TSX write and a fresh read', async () => {
  const dir = tmpProject();
  const file = 'compositions/layers.tsx';
  fs.copyFileSync(path.join(REPO, 'engine/fixture/source/layers.tsx'), path.join(dir, file));
  const ctx = createContext(dir);
  const { value } = (await registry.run('performance_keys', { takes: [stroke], channel: 'y', high: 540 }, ctx)) as { value: string };
  await registry.run('set_tsx_attr', { path: file, element: 'badge', attr: 'y', value }, ctx);
  const { text } = (await registry.run('read_tsx', { path: file }, createContext(dir))) as { text: string };
  assert.deepEqual(checkTsx(text), []);
  assert.ok(text.includes('y=' + value));
});

test('recorded motion on Solver.wind compiles and can be read back by the Node engine', async () => {
  const dir = tmpProject();
  const file = 'compositions/particles.tsx';
  fs.copyFileSync(path.join(REPO, 'engine/fixture/source/particles.tsx'), path.join(dir, file));
  const ctx = createContext(dir);
  const { value } = (await registry.run('performance_keys', { takes: [stroke], channel: 'x', low: -100, high: 100 }, ctx)) as { value: string };
  await registry.run('set_tsx_attr', { path: file, element: 'fall', attr: 'wind', value }, ctx);
  const summary = await compileTsx(dir, file);
  assert.deepEqual(
    summary.diagnostics.filter((d) => d.severity === 'error'),
    [],
  );
  const props = await tsxProps(dir, file, 'fall', 0.5);
  assert.ok(Array.isArray(props));
  assert.equal(props.find((p) => p.name === 'wind')?.value, 100);
});

test('invalid recordings are refused before returning any source', async () => {
  const ctx = createContext(tmpProject());
  const run = (points: unknown[], channel = 'x') => registry.run('performance_keys', { takes: [{ ...stroke, points }], channel }, ctx);
  await assert.rejects(run([{ ...stroke.points[0], x: 2 }]), /invalid input/);
  await assert.rejects(run([{ ms: 0, kind: 'cc', value: 128 }], 'cc'), /invalid input/);
  await assert.rejects(run(stroke.points, 'cc'), /MIDI/);
  await assert.rejects(run([stroke.points[0], { ...stroke.points[1], pressure: undefined }], 'pressure'), /pressure/);
  await assert.rejects(run([stroke.points[0], stroke.points[2], stroke.points[1]]), /time order/);
  await assert.rejects(run([stroke.points[0], stroke.points[0]]), /Release/);
  await assert.rejects(run([{ ...stroke.points[0], ms: 5 }]), /starts/);
});
