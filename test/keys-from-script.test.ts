import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { AGENT_OPS, OUTSIDE_OPS } from '../agent/toolset.ts';
import { createContext } from '../ops/context.ts';
import { registry } from '../ops/registry.ts';
import { tsxProps } from '../ops/tsx-compile.ts';
import { readTsx } from '../ops/tsx-nodes.ts';
import { metaOf } from '../ops/tsx-meta.ts';
import type { Report, Script } from '../ops/key-script.ts';
import { tmpProject } from './helpers.ts';

const rel = 'compositions/jump.tsx';
const script = {
  id: 'jump-1',
  version: 1,
  element: 'jump/letter',
  from: 0.2,
  to: 1.2,
  params: { height: 160, stretch: 0.12 },
  outputs: {
    y: { expr: 't => { const u = t - 0.2; return 540 - height * 4 * u * (1 - u); }', tolerance: 0.25 },
    scaleY: { expr: 't => 1 + stretch * 4 * (t - 0.2) * (1.2 - t)', tolerance: 0.002 },
  },
};
const letter = '<Text id="letter" text="J" start={0.5} duration={2} y={540} scaleY={1} size={100} color="#000000" />';
function fixture(body = letter, fps = 30) {
  const dir = tmpProject();
  const file = path.join(dir, rel);
  const original = `export const meta = {"title":"J"};
export default (<Composition id="jump" width={1280} height={720} fps={${fps}} duration={3}>${body}</Composition>);\n`;
  fs.writeFileSync(file, original);
  const text = () => fs.readFileSync(file, 'utf8');
  const run = (input: object) =>
    registry.run('keys_from_script', { path: rel, ...input }, createContext(dir)) as Promise<{
      before: string;
      commit?: string;
      targets: Report[];
      conflicts: string[];
      fps: number;
      frames: { from: number; to: number };
      changed: boolean;
    }>;
  const apply = async (input: object, before?: string) => run({ ...input, before: before ?? (await run(input)).before, mode: 'apply' });
  const undo = () => registry.run('undo', {}, createContext(dir));
  const history = async () => ((await registry.run('history', {}, createContext(dir))) as { op: string }[]).map((c) => c.op);
  const saved = () => metaOf(readTsx(dir, rel).tree).keyScripts as Script[];
  return { dir, file, text, original, run, apply, undo, history, saved };
}

test('a jump previews without history, survives reopening, changes height and undoes both outputs together', async () => {
  const f = fixture();
  const preview = await f.run({ script });
  assert.deepEqual(preview.frames, { from: 6, to: 36 });
  assert.equal(f.text(), f.original);
  assert.equal(fs.existsSync(path.join(f.dir, 'history')), false);
  assert.equal(preview.targets.length, 2);
  for (const target of preview.targets) {
    assert.equal(target.sampled, 30);
    assert.ok(target.fitted < 30 && target.maxError <= (target.attr === 'y' ? 0.25 : 0.002));
    assert.ok(target.worstFrame >= 6 && target.worstFrame < 36);
  }
  const applied = await f.apply({ script }, preview.before);
  assert.ok(applied.commit);
  assert.deepEqual(applied.targets, preview.targets);
  const first = f.text();
  assert.deepEqual(f.saved()[0].params, script.params);
  assert.equal((await f.apply({ script }, preview.before)).changed, false);
  assert.equal((await f.apply({ id: script.id })).changed, false);
  assert.deepEqual(await f.history(), ['keys_from_script', 'start']);
  const change = { id: script.id, params: { height: 240 } };
  const higher = await f.run(change);
  assert.ok(higher.targets[0].maxChange > 79);
  assert.equal(higher.targets[1].maxChange, 0);
  assert.equal(f.text(), first);
  await f.apply(change, higher.before);
  assert.equal(f.saved()[0].params.height, 240);
  for (let frame = 0; frame < 60; frame++) {
    const t = frame / 30;
    const props = await tsxProps(f.dir, rel, 'letter', 0.5 + t);
    assert.ok(Array.isArray(props));
    const u = frame >= 6 && frame < 36 ? t - 0.2 : 0;
    const arc = 4 * u * (1 - u);
    for (const [name, v, tol] of [
      ['y', 540 - 240 * arc, 0.25],
      ['scaleY', 1 + 0.12 * arc, 0.002],
    ] as const) {
      const actual: number = Number(props.find((p) => p.name === name)?.value);
      assert.ok(Math.abs(actual - v) <= (arc === 0 ? 0 : tol), `${name} at ${frame}: ${actual}`);
    }
  }
  await f.undo();
  assert.equal(f.text(), first);
  await f.undo();
  assert.equal(f.text(), f.original);
});

test('dragging the landing protects both outputs, even with new parameters. Detach preserves the edit', async () => {
  const f = fixture();
  await f.apply({ script });
  const change = { id: script.id, params: { height: 200 } };
  const { before } = await f.run(change);
  const edited = f.text().replace('at: 1.2, value: 540', 'at: 1.3, value: 540');
  assert.notEqual(edited, f.text());
  fs.writeFileSync(f.file, edited);
  await assert.rejects(f.apply(change, before), /changed/);
  const conflict = await f.run(change);
  assert.deepEqual(conflict.conflicts, ['y was edited']);
  await assert.rejects(f.apply(change, conflict.before), /edited/);
  assert.equal(f.text(), edited);
  await f.apply({ id: script.id, detach: true });
  assert.equal(f.saved(), undefined);
  assert.equal(f.text().split('export default')[1], edited.split('export default')[1]);
  const props = await tsxProps(f.dir, rel, 'letter', 1.7);
  assert.ok(Array.isArray(props) && Number(props.find((p) => p.name === 'y')?.value) < 540);
  await f.undo();
  assert.equal(f.text(), edited);
});

test('full layer paths disambiguate repeated node ids, with exact per-frame holds at 29.97 fps', async () => {
  const layer = (id: string) =>
    `<Layer id="${id}"><Text id="letter" text="J" y={540} scaleY={1} size={100} color="#000000" /><Draw id="draw" in={[ref("letter")]} /><Output id="out" in={ref("draw")} /></Layer>`;
  const f = fixture(layer('a') + layer('b'), 29.97);
  await assert.rejects(f.run({ script: { ...script, element: 'letter' } }), /path/);
  const input = { script: { ...script, element: 'jump/b/letter', outputs: { y: { expr: 't => t < 0.7 ? 10 : 30', tolerance: 0 } } } };
  const result = await f.apply(input);
  assert.equal(result.fps, 30000 / 1001);
  assert.equal(result.targets[0].maxError, 0);
  assert.equal(result.targets[0].fitted, 30);
  const [a, b] = readTsx(f.dir, rel).tree.root[0].children;
  assert.equal(a.children[0].attrs.y, '{540}');
  assert.match(b.children[0].attrs.y, /value: 30/);
});

test('another owner, an existing curve, stale dependency or changed input cannot be overwritten', async () => {
  const f = fixture();
  const { before } = await f.run({ script });
  await assert.rejects(f.apply({ script, params: { height: 80 } }, before), /changed/);
  fs.appendFileSync(path.join(f.dir, 'moga.json'), '\n');
  await assert.rejects(f.apply({ script }, before), /changed/);
  await f.apply({ script });
  const initial = f.text();
  const other = { script: { ...script, id: 'other' } };
  assert.match((await f.run(other)).conflicts.join(), /belongs to/);
  await assert.rejects(f.apply(other), /belongs to/);
  assert.equal(f.text(), initial);
  const existing = fixture(letter.replace('y={540}', 'y={[{at:0,value:1},{at:2,value:4,ease:"out"}]}'));
  await assert.rejects(existing.apply({ script }), /already animated/);
  assert.equal(existing.text(), existing.original);
});

test('a bad second formula, unsafe inputs and resource limits fail before any write', async () => {
  const f = fixture();
  for (const expr of [
    't => rand(t)',
    't => Date.now()',
    't => fetch(t)',
    't => eval(t)',
    't => prop("letter","y")',
    't => duration',
    't => 1 / (t - 0.5)',
    't => 10001',
    't => {while(true){} return 0;}',
    't => ' + '1+'.repeat(65) + '1',
    't => ' + '1'.repeat(4097),
  ]) {
    const input = { script: { ...script, outputs: { ...script.outputs, scaleY: { expr, tolerance: 0.002 } } } };
    await assert.rejects(f.run(input), /scaleY|4096/);
  }
  await assert.rejects(f.run({ script, params: { height: Infinity } }), /parameter|number/);
  await assert.rejects(f.run({ script: { ...script, outputs: { d: script.outputs.y } } }), /outputs/);
  await assert.rejects(f.run({ script: { ...script, to: 3 } }), /range/);
  assert.equal(f.text(), f.original);
  const long = fixture(letter.replace('duration={2}', 'duration={2000}'));
  fs.writeFileSync(long.file, long.original.replace('duration={3}', 'duration={2001}'));
  await assert.rejects(long.run({ script: { ...script, to: 1000 } }), /36000/);
  assert.equal(AGENT_OPS.has('keys_from_script') || OUTSIDE_OPS.has('keys_from_script'), false);
  for (const surface of ['mcp', 'http'] as const)
    await assert.rejects(registry.run('keys_from_script', { path: rel, script }, { ...createContext(f.dir), surface }), /local CLI/);
});

test('two applications racing from one preview keep the winning edit intact', async () => {
  const f = fixture();
  const a = { script },
    b = { script, params: { height: 240 } };
  const first = await f.run(a),
    second = await f.run(b);
  const results = await Promise.allSettled([f.apply(a, first.before), f.apply(b, second.before)]);
  assert.equal(results.filter((r) => r.status === 'fulfilled').length, 1);
  const refused = results.find((r) => r.status === 'rejected');
  assert.match(String(refused?.reason), /changed/);
  assert.equal(f.saved()[0].params.height, results[0].status === 'fulfilled' ? 160 : 240);
  assert.deepEqual(await f.history(), ['keys_from_script', 'start']);
  await f.undo();
  assert.equal(f.text(), f.original);
});

test('a moved start follows the element and a malformed stored formula stays inert until requested', async () => {
  const f = fixture();
  await f.apply({ script });
  fs.writeFileSync(f.file, f.text().replace('start={0.5}', 'start={1}'));
  const higher = await f.apply({ id: script.id, params: { height: 240 } });
  assert.deepEqual(higher.conflicts, []);
  const props = await tsxProps(f.dir, rel, 'letter', 1.7);
  assert.ok(Array.isArray(props) && Math.abs(Number(props.find((p) => p.name === 'y')?.value) - 300) < 0.25);
  fs.writeFileSync(f.file, f.text().replace(script.outputs.y.expr, 't => forbidden(t)'));
  assert.deepEqual(await tsxProps(f.dir, rel, 'letter', 1.7), props);
  await assert.rejects(f.run({ id: script.id }), /jump-1.y/);
  await f.apply({ id: script.id, detach: true });
  assert.deepEqual(await tsxProps(f.dir, rel, 'letter', 1.7), props);
});
