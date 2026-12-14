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
import { inlineControls, inlineTarget, preview, previewTargets } from '../core/tool-panel.ts';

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

import { transforms, remap } from '../core/tool-functions.ts';

test('channel mappings are bounded data with explicit order and inclusive thresholds', () => {
  assert.equal(remap(0.25, ['reverse', { power: 2 }]), 0.5625);
  assert.equal(remap(0.25, [{ power: 2 }, 'reverse']), 0.9375);
  assert.equal(remap(0.25, ['smoothstep']), 0.15625);
  assert.equal(
    remap(0.25, [
      {
        curve: [
          [0, 0],
          [0.5, 1],
          [1, 0],
        ],
      },
    ]),
    0.5,
  );
  assert.equal(
    remap(0.75, [
      {
        curve: [
          [0, 0],
          [0.5, 1],
          [1, 0],
        ],
      },
    ]),
    0.5,
  );
  assert.equal(remap(0.75, [{ threshold: 0.75 }]), 1);
  assert.equal(remap(0.74, [{ threshold: 0.75 }]), 0);
  assert.ok(remap(0.25, [{ bezier: [0.42, 0, 0.58, 1] }]) < 0.2);
  for (const map of [
    [],
    Array(9).fill('reverse'),
    null,
    'x => x',
    { power: 0 },
    { threshold: 1.1 },
    { threshold: 0, power: 1 },
    { bezier: [0, 1] },
    {
      curve: [
        [0, 0],
        [0, 1],
        [1, 1],
      ],
    },
    {
      curve: [
        [0, 0],
        [0.9, 1],
      ],
    },
  ]) {
    assert.equal(transforms(map), null);
    const t = parseTsx(composition([{ element: 'bar', type: 'slider', channels: [{ ...ch, map }] }], '<Rect id="bar" w={90} h={20} />'));
    assert.equal(inlineTarget(rel, t, 'bar'), null);
  }
});

for (const recorded of [false, true])
  test('a ' + (recorded ? 'recording' : 'sparse gesture') + ' samples nonlinear outputs and switches the lamp without a fade', async () => {
    const s = example('linked');
    const { dir, tree, pick, apply, keys, undo, read } = fixture(s);
    const at = inlineTarget(rel, tree(), 'pulse')!;
    assert.deepEqual({ ...previewTargets(at, 'pulse', points[1]!) }, { pulse: { radius: 272, spread: 330 }, bar: { w: 160 }, lamp: { opacity: 1 } });
    const source = tsxPreview(dir, rel, parseTsx, previewTargets(at, 'pulse', points[1]!));
    assert.ok('entry' in source);
    const live = parseTsx(source.files[source.entry]!).root[0]!.children;
    assert.deepEqual([live[0]!.attrs.radius, live[1]!.children[0]!.attrs.w, live[2]!.attrs.opacity], ['{272}', '{160}', '{1}']);
    assert.equal(read(), s);
    await apply({ ...(await pick('pulse')), recorded, points });
    const lamp = keys('lamp', 'opacity');
    assert.ok(lamp.every((k) => k.ease === 'hold'));
    assert.deepEqual(
      lamp.map((k) => k.at),
      keys('bar', 'w').map((k) => k.at),
    );
    assert.equal(tsxParams(rel, tree()).params.filter((p) => p.stops?.length).length, 4);
    const boxes = await tsxBoxesAt(dir, rel, [0, 1.5, 3]);
    assert.ok('frames' in boxes);
    assert.deepEqual(
      boxes.frames.map((f) => Math.round(f.find((e) => e.id === 'pulse/halo')!.w)),
      [256, 376, 544],
    );
    for (const [t, value] of [
      [0, 0.12],
      [32 / 30, 0.12],
      [33 / 30, 1],
      [2, 1],
    ] as const) {
      const props = await tsxProps(dir, rel, 'lamp', t);
      assert.ok(Array.isArray(props));
      assert.equal(props.find((p) => p.name === 'opacity')?.value, value);
    }
    await undo();
    assert.equal(read(), s);
  });

test('one diamond can key the same attribute on two nodes and undo together', async () => {
  const s = example('linked');
  const { tree, pick, apply, keys, undo, read } = fixture(s);
  const at = inlineTarget(rel, tree(), 'meter/bar', 1)!;
  const p = { ...home, x: 1 };
  assert.deepEqual({ ...previewTargets(at, 'meter/bar', p) }, { bar: { opacity: 0.9 }, pulse: { opacity: 0.2 } });
  await apply({ ...(await pick('meter/bar', 1)), keyTime: 1.5, points: [p] });
  assert.deepEqual(keys('bar', 'opacity'), [{ at: 1.5, value: 0.9 }]);
  assert.deepEqual(keys('pulse', 'opacity'), [{ at: 1.5, value: 0.2 }]);
  await undo();
  assert.equal(read(), s);
});

test('linked channels share a playback window, keep surrounding keys and reject stale secondary nodes', async () => {
  const body =
    '<Group id="a" start={1} duration={5}><Rect id="bar" w={[{at:0,value:80},{at:5,value:180}]} h={20} /></Group><Group id="b" start={3} duration={4}><Rect id="bar" w={200} h={20} /></Group>';
  const control = {
    element: 'a/bar',
    type: 'slider',
    channels: [
      { ...ch, map: { power: 2 } },
      { ...ch, element: 'b/bar', map: 'reverse' },
    ],
  };
  const s = composition([control], body);
  const { tree, pick, apply, keys, read, undo, file } = fixture(s);
  const at = inlineTarget(rel, tree(), control.element)!;
  assert.equal(at.start, 3);
  assert.equal(at.recordMs, 3000);
  assert.deepEqual({ ...previewTargets(at, control.element, home) }, { 'scene/a/bar': { w: 120 }, 'scene/b/bar': { w: 200 } });
  const snap = await pick(control.element);
  await assert.rejects(apply({ ...snap, keyTime: 2, points: [home] }));
  await assert.rejects(apply({ ...snap, keyTime: 6, points: [home] }));
  await apply({ ...snap, recorded: true, points: [home, { x: 1, y: 0.5, ms: 1000 }] });
  assert.equal(keys('a/bar', 'w').find((k) => k.at === 3)?.value, 180);
  assert.equal(keys('a/bar', 'w').at(-1)?.at, 5);
  assert.equal(keys('a/bar', 'w')[0]?.at, 0);
  assert.equal(keys('b/bar', 'w').at(-1)?.at, 1);
  assert.equal(keys('b/bar', 'w').at(-1)?.value, 160);
  await undo();
  assert.equal(read(), s);
  const changed = s.replace('w={200}', 'w={222}');
  fs.writeFileSync(file, changed);
  await assert.rejects(apply({ ...snap, points }), /changed/);
  assert.equal(read(), changed);
  for (const invalid of [
    s.replace('b/bar', 'missing'),
    s.replace('start={3}', 'start={6}'),
    s.replace('start={3}', 'start={3} speed={2}'),
    s.replace('b/bar', 'scene/a/bar'),
  ]) {
    assert.equal(inlineTarget(rel, parseTsx(invalid), control.element), null);
  }
});

test('manual threshold keys switch on the requested frame in both directions', async () => {
  const { dir, pick, apply, keys } = fixture(example('linked'));
  for (const [frame, x] of [
    [0, 0.5],
    [4, 0.68],
    [7, 0.2],
  ] as const) {
    await apply({ ...(await pick('pulse')), keyTime: frame / 30, points: [{ ...home, x }] });
  }
  assert.ok(keys('lamp', 'opacity').every((k) => k.ease === 'hold'));
  for (const frame of [3, 4, 6, 7]) {
    const props = await tsxProps(dir, rel, 'lamp', frame / 30);
    assert.ok(Array.isArray(props));
    assert.equal(props.find((p) => p.name === 'opacity')?.value, frame < 4 || frame >= 7 ? 0.12 : 1);
  }
});

test('an invalid result on a secondary Code layer rejects the whole edit', async () => {
  const s = example('linked').replace(
    '"element":"pulse","attr":"opacity","input":"x","to":[0.2,1]',
    '"element":"pulse","attr":"radius","input":"x","to":[-90,128]',
  );
  const { pick, apply, read } = fixture(s);
  await assert.rejects(apply({ ...(await pick('meter/bar', 1)), keyTime: 1, points: [{ ...home, x: 1 }] }), /radius/);
  assert.equal(read(), s);
});
