// Bake one numeric expression into ordinary keys from its row (#2009): expression_bake_target and bake_expression,
// beside a control's own bake (test/tool-bindings.test.ts). docs/decisions/tool-panels.md#bake
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { tmpProject } from './helpers.ts';
import { registry } from '../ops/registry.ts';
import { createContext } from '../ops/context.ts';
import { readTsx } from '../ops/tsx-nodes.ts';
import { tsxBoxesAt, tsxProps } from '../ops/tsx-compile.ts';
import { findElement } from '../core/tsx-attr.ts';
import { stopsOf } from '../core/tsx-values.ts';

const rel = 'compositions/jump.tsx';
function fixture(source: string) {
  const dir = tmpProject(),
    ctx = createContext(dir);
  const file = path.join(dir, rel);
  fs.writeFileSync(file, source);
  const tree = () => readTsx(dir, rel).tree;
  const read = () => fs.readFileSync(file, 'utf8');
  const keys = (id: string, attr: string) => {
    const found = findElement(tree(), id);
    assert.ok('el' in found);
    return stopsOf(found.el.attrs[attr]!, 30)!;
  };
  const undo = () => registry.run('undo', {}, ctx);
  return { ctx, dir, file, tree, read, keys, undo };
}
function composition(controls: unknown[], body: string) {
  return (
    'export const meta = ' +
    JSON.stringify({ controls }) +
    ';\nexport default (<Composition id="scene" width={640} height={360} duration={8} fps={30}>' +
    body +
    '</Composition>);'
  );
}
// #2009: one numeric expression baked alone, over its layer's whole active window.
const jump = (fps = 30, extra = '') =>
  `export default (<Composition id="scene" width={1080} height={1080} duration={3} fps={${fps}}>
  <Text id="J" text="J" start={0.5} duration={2} size={100} color="black"
    y={t => { const p = clamp(t - 0.2, 0, 1); return 540 - 160 * 4 * p * (1 - p); }}
    scaleY={t => { const p = clamp(t - 0.2, 0, 1); return 1 + 0.12 * 4 * p * (1 - p); }} />${extra}
</Composition>);`;
type ExpressionPreview = {
  before: string;
  fps: number;
  targets: {
    element: string;
    attr: string;
    keys: number;
    sampled: number;
    first: number;
    offset: number;
    maxError: number;
    worstFrame: number;
    fallback: boolean;
    why?: string;
  }[];
};

test('a time-only expression bakes alone to 60, 31 or 3 verified keys and undoes in one step', async () => {
  const { ctx, dir, read, keys, tree, undo } = fixture(jump());
  const original = read();
  const plan = (attr: string, opts: object = {}) =>
    registry.run('expression_bake_target', { path: rel, element: 'J', attr, ...opts }, ctx) as Promise<ExpressionPreview>;
  const bake = (attr: string, before: string, opts: object = {}) => registry.run('bake_expression', { path: rel, element: 'J', attr, before, ...opts }, ctx);
  const at = async (frame: number) => {
    const props = await tsxProps(dir, rel, 'J', frame / 30);
    assert.ok(Array.isArray(props));
    return { y: Number(props.find((p) => p.name === 'y')?.value), scaleY: Number(props.find((p) => p.name === 'scaleY')?.value) };
  };
  const live: { y: number; scaleY: number }[] = [];
  for (let frame = 15; frame < 75; frame++) live.push(await at(frame));
  // peak at local 0.7 s (frame 36), landing from local 1.2 s (frame 51)
  assert.equal(live[21].y, 380);
  assert.ok(Math.abs(live[21].scaleY - 1.12) < 1e-12);
  assert.equal(live[36].y, 540);
  const tolerances = { y: 0.25, scaleY: 0.002 } as const;
  for (const attr of ['y', 'scaleY'] as const) {
    const dense = await plan(attr, { perFrame: true });
    const exact = await plan(attr);
    const fit = await plan(attr, { tolerance: tolerances[attr] });
    assert.deepEqual([dense.targets[0].keys, exact.targets[0].keys, fit.targets[0].keys], [60, 31, 3]);
    assert.deepEqual([fit.targets[0].first, fit.targets[0].sampled, fit.targets[0].offset], [15, 60, 0]);
    assert.equal(exact.targets[0].maxError, 0);
    assert.ok(fit.targets[0].maxError <= tolerances[attr]);
    assert.equal(fit.targets[0].fallback, false);
  }
  assert.equal(read(), original);
  const fit = await plan('y', { tolerance: 0.25 });
  // a preview made with other options, or none, does not confirm this one
  await assert.rejects(bake('y', fit.before), (e: Error & { code?: string }) => e.code === 'bake/changed');
  await assert.rejects(bake('y', fit.before, { tolerance: 0.5 }), (e: Error & { code?: string }) => e.code === 'bake/changed');
  assert.equal(read(), original);
  await bake('y', fit.before, { tolerance: 0.25 });
  assert.deepEqual(
    keys('J', 'y').map((k) => [k.at, k.value]),
    [
      [0.2, 540],
      [0.7, 380],
      [1.2, 540],
    ],
  );
  // scaleY reads the same clock and stays an expression
  const J = findElement(tree(), 'J');
  assert.ok('el' in J && J.el.attrs.scaleY!.includes('=>'));
  for (let frame = 15; frame < 75; frame++) {
    const now = await at(frame);
    assert.ok(Math.abs(now.y - live[frame - 15].y) <= 0.25);
    assert.equal(now.scaleY, live[frame - 15].scaleY);
  }
  await undo();
  assert.equal(read(), original);
});

test('a property bound to a control bakes alone while the control and its other targets stay live', async () => {
  const control = { element: 'height', attr: 'value', scope: 'composition', type: 'slider', min: 0, max: 300, step: 1 };
  const source = composition(
    [control],
    `<Null id="height" value={[{at:0,value:160},{at:0.7,value:240,ease:"hold"}]}/>
    <Text id="J" text="J" start={0.5} duration={2} size={100} color="black"
    y={t => { const p = clamp(t - 0.2,0,1); return 540 - prop("height","value") * 4 * p * (1 - p); }}
    scaleY={t => { const p = clamp(t - 0.2,0,1); return 1 + prop("height","value") / 2000 * 4 * p * (1 - p); }} />`,
  );
  const { ctx, read, keys, tree, undo } = fixture(source);
  const plan = (await registry.run('expression_bake_target', { path: rel, element: 'J', attr: 'y', tolerance: 0.25 }, ctx)) as ExpressionPreview;
  assert.equal(plan.targets.length, 1);
  await registry.run('bake_expression', { path: rel, element: 'J', attr: 'y', tolerance: 0.25, before: plan.before }, ctx);
  assert.equal(keys('J', 'y').length, plan.targets[0].keys);
  const J = findElement(tree(), 'J');
  assert.ok('el' in J && J.el.attrs.scaleY!.includes('prop("height","value")'));
  assert.equal(keys('height', 'value').length, 2);
  // the control now drives only scaleY
  const next = (await registry.run('control_bake_target', { path: rel, element: 'height', control: 0 }, ctx)) as ExpressionPreview;
  assert.deepEqual(
    next.targets.map((t) => t.attr),
    ['scaleY'],
  );
  await undo();
  assert.equal(read(), source);
});

test('an expression bake refuses a hand edit after its preview and says why a target cannot bake', async () => {
  const extra = `
  <Rect id="still" w={10} h={10} fill="red" x={40} />
  <Rect id="tint" w={10} h={10} fill={t => t > 1 ? "#ff0000" : "#00ff00"} />
  <Repeat id="row" count={2}><Rect id="dot" w={10} h={10} fill="red" x={(t, i) => i * t} /></Repeat>
  <Layer id="slow" speed={2}><Rect id="box" w={10} h={10} fill="red" x={t => t * 10} /><Draw id="slow-draw" in={[ref('box')]} /><Output id="slow-out" in={ref('slow-draw')} /></Layer>
  <Rect id="late" start={3} duration={1} w={10} h={10} fill="red" x={t => t} />`;
  const { ctx, file, read } = fixture(jump(30, extra));
  const plan = (element: string, attr: string) => registry.run('expression_bake_target', { path: rel, element, attr }, ctx) as Promise<ExpressionPreview>;
  for (const [element, attr, code] of [
    ['still', 'x', 'bake/not_expression'],
    ['tint', 'fill', 'bake/not_number'],
    ['row/dot', 'x', 'bake/context'],
    ['slow/box', 'x', 'bake/clock'],
    ['late', 'x', 'bake/window'],
    ['J', 'missing', 'bake/not_expression'],
  ])
    await assert.rejects(plan(element, attr), (e: Error & { code?: string }) => e.code === code || assert.fail(`${element}.${attr}: ${e.code} ${e.message}`));
  const { before } = await plan('J', 'y');
  const edited = read().replace('540 - 160', '540 - 150');
  fs.writeFileSync(file, edited);
  await assert.rejects(
    registry.run('bake_expression', { path: rel, element: 'J', attr: 'y', before }, ctx),
    (e: Error & { code?: string }) => e.code === 'bake/changed',
  );
  assert.equal(read(), edited);
});

test('expression bakes keep each layer’s own frames at 29.97 fps, staggered, repeated ids and a single frame', async () => {
  const extra = `
  <Layer id="a" start={0.4} duration={1}><Rect id="dot" w={10} h={10} fill="red" x={t => 100 * t} /><Draw id="a-draw" in={[ref('dot')]} /><Output id="a-out" in={ref('a-draw')} /></Layer>
  <Layer id="b" start={1.1} duration={1}><Rect id="dot" w={10} h={10} fill="red" x={t => t < 0.5 ? 0 : 30} /><Draw id="b-draw" in={[ref('dot')]} /><Output id="b-out" in={ref('b-draw')} /></Layer>
  <Rect id="blink" start={2} duration={0.03} w={10} h={10} fill="red" x={t => 7 + t} />`;
  const { ctx, dir, read, keys, undo } = fixture(jump(29.97, extra));
  const original = read();
  const at = async (id: string, frames: number[]) => {
    const boxes = await tsxBoxesAt(
      dir,
      rel,
      frames.map((f) => (f * 1001) / 30000),
    );
    assert.ok('frames' in boxes);
    return boxes.frames.map((f) => f.find((e) => e.id === id)?.matrix.slice());
  };
  const frames = Array.from({ length: 90 }, (_, i) => i);
  const J = await tsxBoxesAt(
    dir,
    rel,
    frames.map((f) => (f * 1001) / 30000),
  );
  assert.ok('frames' in J);
  const live = { a: await at('a/dot', frames), b: await at('b/dot', frames), J };
  const bake = async (element: string, attr: string) => {
    const plan = (await registry.run('expression_bake_target', { path: rel, element, attr }, ctx)) as ExpressionPreview;
    await registry.run('bake_expression', { path: rel, element, attr, before: plan.before }, ctx);
    return plan.targets[0];
  };
  const j = await bake('J', 'y');
  assert.deepEqual([j.first, j.sampled], [15, 60]);
  const a = await bake('scene/a/dot', 'x');
  const b = await bake('scene/b/dot', 'x');
  assert.equal(a.first, 12);
  assert.equal(b.first, 33);
  assert.equal(keys('scene/b/dot', 'x').length, 2);
  const blink = await bake('blink', 'x');
  assert.equal(blink.sampled, 1);
  assert.equal(keys('blink', 'x').length, 1);
  assert.deepEqual(await at('a/dot', frames), live.a);
  assert.deepEqual(await at('b/dot', frames), live.b);
  const now = await tsxBoxesAt(
    dir,
    rel,
    frames.map((f) => (f * 1001) / 30000),
  );
  assert.ok('frames' in now);
  // printed keys round-trip to the last bit or so of a double
  for (const [i, f] of now.frames.entries())
    for (const [k, box] of f.entries())
      box.quad.forEach((p, n) => p.forEach((v, axis) => assert.ok(Math.abs(v - live.J.frames[i]![k]!.quad[n]![axis]!) < 1e-9, `frame ${i} ${box.id}`)));
  for (let i = 0; i < 4; i++) await undo();
  assert.equal(read(), original);
});
