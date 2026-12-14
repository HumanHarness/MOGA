import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import type { RpcInput } from '../core/operation-rpc.ts';
import { createContext } from '../ops/context.ts';
import { registry } from '../ops/registry.ts';
import { tsxProps } from '../ops/tsx-compile.ts';
import { parseTsx } from '../ops/tsx-parse.ts';
import { beginTake, sampleTake, stopTake, takeEdit, takeElapsed, takeTarget } from '../studio/features/take-recording.ts';
import { CLOSED, step, type TsxState } from '../studio/features/tsx-phase.ts';
import { REPO, tmpProject } from './helpers.ts';

const source = fs.readFileSync(path.join(REPO, 'engine/fixture/source/layers.tsx'), 'utf8');
const rel = 'compositions/layers.tsx';
const pick = { kind: 'layer', layer: 'badge' } as const;
const ready = (text = source): TsxState => ({ ...CLOSED, phase: 'ready', path: rel, revision: 1, text, tree: parseTsx(text) });

test('capture starts on first press, keeps pauses between strokes and stops at the end on the layer clock', () => {
  const state = ready(source.replace('id="badge"', 'id="badge" start={1} duration={1.5}'));
  assert.equal(takeTarget(state, pick, 0.99), null);
  assert.equal(takeTarget(state, pick, 2.5), null);
  const t = takeTarget(state, pick, 1.25)!;
  assert.deepEqual([t.from, t.to], [250, 1500]);
  const armed = beginTake(t);
  assert.equal(takeElapsed(armed, 500), 0);
  assert.equal(sampleTake(armed, 'move', 0, 0, 100), armed);
  let r = sampleTake(armed, 'down', 0.5, 1, 550);
  assert.equal(sampleTake(r, 'down', 0, 0, 600), r);
  r = sampleTake(r, 'move', 1.1, -0.1, 750.25);
  r = sampleTake(r, 'up', 1, 0, 800);
  r = sampleTake(r, 'down', 0.2, 0.3, 1600);
  r = sampleTake(r, 'move', 0.4, 0.5, 2300);
  assert.equal(r.stopped, true);
  assert.equal(r.pressed, false);
  assert.equal(r.duration, 1250);
  assert.equal(takeElapsed(r, 3000), 1250);
  assert.deepEqual(
    r.points.map((p) => [p.ms, p.kind]),
    [
      [250, 'down'],
      [450.25, 'move'],
      [500, 'up'],
      [1300, 'down'],
      [1500, 'move'],
      [1500, 'up'],
    ],
  );
  assert.deepEqual([r.points[1].x, r.points[1].y], [1, 0]);
  assert.equal(takeEdit(r, state, pick)?.take.to, 1500);
  assert.equal(sampleTake(r, 'up', 0, 0, 2600), r);
});

test('a recording cannot follow a changed selection or overwrite a new source', async () => {
  const state = ready();
  assert.equal(takeTarget(ready(source.replace('x={420}', 'x={(t)=>t*20}')), pick, 0), null);
  assert.equal(takeTarget(ready(source.replace('x={420}', '')), pick, 0), null);
  assert.equal(takeTarget({ ...state, flight: { read: true, n: 1 } }, pick, 0), null);
  const draft = sampleTake(beginTake(takeTarget(state, pick, 0)!), 'down', 0, 0, 50);
  assert.equal(takeEdit(draft, state, pick), null);
  assert.equal(takeEdit(stopTake(draft, 50), state, pick), null);
  const stopped = stopTake(draft, 1100);
  assert.equal(takeEdit(stopped, state, { kind: 'layer', layer: 'title' }), null);
  assert.equal(takeEdit(stopped, { ...state, path: 'compositions/other.tsx' }, pick), null);
  assert.equal(takeEdit(stopped, { ...state, revision: 2 }, pick), null);
  const changed = source.replace('x={420}', 'x={421}');
  assert.equal(takeEdit(stopped, ready(changed), pick), null);
  const dir = tmpProject();
  const file = path.join(dir, rel);
  fs.writeFileSync(file, changed);
  const ctx = createContext(dir);
  await assert.rejects(registry.run('apply_take', { path: rel, ...takeEdit(stopped, state, pick)! }, ctx), /changed after recording/);
  assert.equal(fs.readFileSync(file, 'utf8'), changed);
  assert.deepEqual(await registry.run('history', {}, ctx), []);
});

test('one queued recording maps both coordinates, preserves surrounding animation and undoes in one step', async () => {
  const state = ready();
  let r = sampleTake(beginTake(takeTarget(state, pick, 0.25)!), 'down', 0.25, 0.5, 100);
  r = sampleTake(r, 'move', 0.75, 0.25, 500);
  r = sampleTake(r, 'up', 0.75, 0.25, 510);
  const edit = takeEdit(stopTake(r, 600), state, pick)!;
  const [writing, sends] = step(state, { type: 'edit', edit });
  assert.equal(sends.length, 1);
  const write = sends[0];
  assert.ok(write.type === 'write' && 'take' in write.edit);
  const request: RpcInput<'apply_take'> = { path: write.path, ...write.edit };
  const dir = tmpProject();
  const file = path.join(dir, rel);
  fs.writeFileSync(file, source);
  const ctx = createContext(dir);
  const result = (await registry.run('apply_take', request, ctx)) as { tree: NonNullable<TsxState['tree']>; text: string };
  const [applied] = step(writing, { type: 'written', n: write.n, tree: result.tree, text: result.text });
  assert.equal(applied.revision, 2);
  const xy = async (t: number) => {
    const props = await tsxProps(dir, rel, 'badge', t);
    assert.ok(Array.isArray(props));
    return ['x', 'y'].map((attr) => props.find((p) => p.name === attr)?.value);
  };
  assert.deepEqual(await xy(0.1), [420, 360]);
  assert.deepEqual(await xy(0.25), [320, 360]);
  assert.deepEqual(await xy(0.45), [320, 360]);
  assert.deepEqual(await xy(0.7), [960, 180]);
  assert.deepEqual(await xy(0.75), [420, 360]);
  await registry.run('undo', {}, ctx);
  assert.equal(fs.readFileSync(file, 'utf8'), source);
});
