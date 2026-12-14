import { keyEdit, tsxParams } from '../studio/features/tsx-keys.ts';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { tmpProject, REPO } from './helpers.ts';
import { registry } from '../ops/registry.ts';
import { createContext } from '../ops/context.ts';
import { readTsx } from '../ops/tsx-nodes.ts';
import { parseTsx } from '../ops/tsx-parse.ts';
import { tsxBoxesAt, tsxProps } from '../ops/tsx-compile.ts';
import { tsxPreview } from '../ops/engine-preview.ts';
import { findElement } from '../core/tsx-attr.ts';
import { stopsOf } from '../core/tsx-values.ts';
import { inlineControls, inlineTarget, preview } from '../core/tool-panel.ts';

const rel = 'compositions/parameters.tsx';
const home = { ms: 0, x: 0.5, y: 0.5 };
const points = [home, { x: 1, y: 0, ms: 3000 }];
const example = (name: string) => fs.readFileSync(path.join(REPO, 'examples/camera-pad', name + '.tsx'), 'utf8');
function fixture(source = example('parameters')) {
  const dir = tmpProject(),
    ctx = createContext(dir);
  const file = path.join(dir, rel);
  fs.writeFileSync(file, source);
  fs.writeFileSync(path.join(dir, 'compositions/pulse.tsx'), example('pulse'));
  const tree = () => readTsx(dir, rel).tree;
  const read = () => fs.readFileSync(file, 'utf8');
  const keys = (id: string, attr: string) => {
    const found = findElement(tree(), id);
    assert.ok('el' in found);
    return stopsOf(found.el.attrs[attr]!)!;
  };
  const pick = async (element: string, control?: number) => {
    const {
      before,
      revision,
      control: index,
    } = (await registry.run('tool_gesture_target', { path: rel, inline: true, element, control }, ctx)) as {
      before: string;
      revision: string;
      control: number;
    };
    return { before, revision, element, control: index, path: rel };
  };
  const apply = (args: object) => registry.run('apply_tool_gesture', args, ctx);
  const undo = () => registry.run('undo', {}, ctx);
  return { dir, file, tree, read, keys, pick, apply, undo };
}

test('recorded Code layer parameters drive the compiled instance on its local clock and undo together', async () => {
  const original = example('parameters').replace('<Pulse id="pulse"', '<Pulse id="pulse" start={2} duration={5}');
  const { dir, tree, keys, pick, apply, read, undo } = fixture(original);
  const names = inlineControls(rel, tree());
  assert.equal(names.length, 3);
  const at = names[0]!.at;
  assert.equal(at.start, 2);
  assert.equal(at.recordMs, 5000);
  assert.deepEqual(preview(at, points[1]!), { spread: 360, radius: 228 });
  const snapshot = await pick('pulse');
  await apply({ ...snapshot, recorded: true, points });
  assert.deepEqual(
    keys('pulse', 'spread').map((k) => k.at),
    keys('pulse', 'radius').map((k) => k.at),
  );
  assert.equal(keys('pulse', 'radius')[0]!.at, 0);
  const row = tsxParams(rel, tree());
  assert.equal(row.params.length, 2);
  const radius = row.params.find((p) => p.name === 'pulse/radius')!;
  assert.equal(radius.stops![0]!.t, 2);
  const node = radius.node!;
  assert.ok('offset' in node);
  const edit = keyEdit('{[{at:0,value:128},{at:3,value:228}]}', { t: 5, to: 4 }, 30, node.offset);
  assert.ok('src' in edit);
  assert.equal(stopsOf(edit.src)!.at(-1)!.at, 2);
  const drawn = await tsxBoxesAt(dir, rel, [2, 3.5, 5]);
  assert.ok('frames' in drawn);
  assert.deepEqual(
    drawn.frames.map((f) => Math.round(f.find((e) => e.id === 'pulse/halo')!.w)),
    [256, 356, 456],
  );
  assert.deepEqual(
    drawn.frames.map((f) => Math.round(f.find((e) => e.id === 'pulse')!.w)),
    [448, 608, 768],
  );
  await assert.rejects(apply({ ...snapshot, recorded: true, points }), /target changed/);
  await undo();
  assert.equal(read(), original);
});

test('a slider can key several tracks at once on a nested node and retain surrounding keys', async () => {
  const s = example('parameters').replace('id="meter"', 'id="meter" start={2} duration={8}');
  const { tree, keys, pick, apply, undo, read } = fixture(s);
  const snap = await pick('meter/bar');
  const at = inlineTarget(rel, tree(), snap.element)!;
  assert.equal(at.binding?.tune, 'bar');
  assert.equal(at.start, 2);
  await assert.rejects(apply({ ...snap, keyTime: 1, points: [home] }));
  await assert.rejects(apply({ ...snap, keyTime: 10, points: [home] }));
  await assert.rejects(apply({ ...snap, keyTime: 3, recorded: true, points: [home] }));
  await apply({ ...snap, recorded: true, points });
  const first = read();
  assert.equal(keys('bar', 'w').at(-1)!.value, 730);
  const mid = await pick('meter/bar');
  await apply({ ...mid, keyTime: 3, points: [{ ...home, x: 0 }] });
  for (const [attr, value] of [
    ['w', 70],
    ['opacity', 0.05],
  ] as const) {
    const stops = keys('bar', attr);
    assert.equal(stops.find((k) => k.at === 1)?.value, value);
    assert.equal(stops[0]!.at, 0);
    assert.equal(stops.at(-1)!.at, 3);
  }
  await undo();
  assert.equal(read(), first);
  await undo();
  assert.equal(read(), s);
});

test('two controls on the same element stay distinct and a single slider uses its authored range', async () => {
  const { tree, pick, apply, keys } = fixture();
  const snap = await pick('pulse', 2);
  const at = inlineTarget(rel, tree(), 'pulse', snap.control)!;
  assert.ok(at.binding?.slider);
  assert.equal(preview(at, { ...home, x: at.binding.home }).radius, 128);
  await assert.rejects(apply({ ...snap, control: 0, keyTime: 1, points: [home] }), /changed/);
  await apply({ ...snap, keyTime: 1.5, points: [{ ...home, x: 1 }] });
  assert.deepEqual(keys('pulse', 'radius'), [{ at: 1.5, value: 280 }]);
  assert.equal(keys('pulse', 'spread'), null);
});

function composition(controls: unknown[], body: string) {
  return (
    'export const meta = ' +
    JSON.stringify({ controls }) +
    ';\nexport default (<Composition id="scene" width={640} height={360} duration={8} fps={30}>' +
    body +
    '</Composition>);'
  );
}
const ch = { attr: 'w', input: 'x', by: 40 };
test('a named Html parameter has the same preview and recorded values under a clock group', async () => {
  const s = composition(
    [{ element: 'clock/page', type: 'pad', channels: [{ ...ch, attr: 'param:size' }] }],
    '<Group id="clock" start={1}><Html id="page" src="pages/test.html" w={200} h={100} param:size={80} /></Group>',
  );
  const { dir, tree, pick, apply, keys, undo, read } = fixture(s);
  const at = inlineTarget(rel, tree(), 'clock/page')!;
  const over = preview(at, points[1]!);
  assert.deepEqual(over, { 'param:size': 120 });
  const source = tsxPreview(dir, rel, parseTsx, { page: over });
  assert.ok('entry' in source && source.files[source.entry]!.includes('param:size={120}'));
  assert.equal(read(), s);
  await apply({ ...(await pick('clock/page')), recorded: true, points });
  assert.equal(keys('page', 'param:size').at(-1)!.at, 3);
  const props = await tsxProps(dir, rel, 'page', 2.5);
  assert.ok(Array.isArray(props));
  assert.equal(props.find((p) => p.name === 'param:size')?.value, 100);
  await undo();
  assert.equal(read(), s);
});
test('duplicate ids tune and edit only the node at the declared path', async () => {
  const body = ['one', 'two'].map((id) => '<Group id="' + id + '"><Rect id="bar" w={90} h={20} fill="#ffffff" /></Group>').join('');
  const { tree, dir, pick, apply, keys } = fixture(composition([{ element: 'two/bar', type: 'pad', channels: [ch] }], body));
  const at = inlineTarget(rel, tree(), 'two/bar')!;
  const tune = at.binding!.tune;
  assert.equal(tune, 'scene/two/bar');
  const source = tsxPreview(dir, rel, parseTsx, { [tune]: preview(at, points[1]!) });
  assert.ok('entry' in source);
  assert.deepEqual(
    parseTsx(source.files[source.entry]!).root[0]!.children.map((c) => c.children[0]!.attrs.w),
    ['{90}', '{130}'],
  );
  await apply({ ...(await pick('two/bar')), recorded: true, points });
  assert.equal(keys('one/bar', 'w'), null);
  assert.equal(keys('two/bar', 'w').at(-1)!.value, 130);
});

test('invalid hints, nonnumeric attributes, wiring and expressions are never writable as numeric controls', () => {
  for (const channels of [
    [ch, ch],
    [],
    [{ ...ch, by: 0 }],
    [{ ...ch, input: 'y' }],
    [{ ...ch, min: 92, max: 100 }],
    ...['id', 'start', 'in', 'duration', 'fill', 'missing', '__proto__', 'x', 'constructor'].map((attr) => [{ ...ch, attr }]),
  ]) {
    const t = parseTsx(composition([{ element: 'bar', type: 'slider', channels }], '<Rect id="bar" w={90} h={20} fill="#ffffff" x={t=>t*2} />'));
    assert.equal(inlineTarget(rel, t, 'bar'), null);
  }
});
test('the compiler rejects one out-of-range track before either attribute is changed', async () => {
  const s = example('parameters').replace('"by":-100', '"by":-400');
  const { pick, apply, read } = fixture(s);
  await assert.rejects(apply({ ...(await pick('pulse')), recorded: true, points }), /radius/);
  assert.equal(read(), s);
});
