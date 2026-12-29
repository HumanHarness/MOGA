import { controlSections } from '../core/tool-console.ts';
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
    return stopsOf(found.el.attrs[attr]!, 30)!;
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
  const sample = async (element: string, control: number, midi?: MidiEvent[]) => {
    const snapshot = (await registry.run('tool_gesture_target', { path: rel, inline: true, element, control, sample: true, midi }, ctx)) as {
      points: Sample[];
      before: string;
      revision: string;
    };
    return { path: rel, element, control, revision: snapshot.revision, before: snapshot.before, points: snapshot.points };
  };
  return { ctx, dir, file, tree, read, keys, pick, apply, undo, sample };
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
  assert.equal(stopsOf(edit.src, 30)!.at(-1)!.at, 2);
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
test('a named Html parameter has the same preview and recorded values on a clock of its own', async () => {
  const s = composition(
    [{ element: 'page', type: 'pad', channels: [{ ...ch, attr: 'param:size' }] }],
    '<Html id="page" start={1} src="pages/test.html" w={200} h={100} param:size={80} />',
  );
  const { dir, tree, pick, apply, keys, undo, read } = fixture(s);
  const at = inlineTarget(rel, tree(), 'page')!;
  const over = preview(at, points[1]!);
  assert.deepEqual(over, { 'param:size': 120 });
  const source = tsxPreview(dir, rel, parseTsx, { page: over });
  assert.ok('entry' in source && source.files[source.entry]!.includes('param:size={120}'));
  assert.equal(read(), s);
  await apply({ ...(await pick('page')), recorded: true, points });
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
    '<Group id="a"><Rect id="bar" start={1} duration={5} w={[{at:0,value:80},{at:5,value:180}]} h={20} /></Group><Group id="b"><Rect id="bar" start={3} duration={4} w={200} h={20} /></Group>';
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
    s.replace('<Group id="b">', '<Layer id="b" speed={2}>').replace('</Group></Composition>', '</Layer></Composition>'),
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

import { execFileSync } from 'node:child_process';
import { clockTake, manualPoint, sourcePoints, midiPoint, type MidiEvent } from '../core/tool-sources.ts';
import type { Sample } from '../core/tool-recording.ts';

test('manual routing admits only the declared device on each axis and leaves legacy controls free', () => {
  const t = parseTsx(example('inputs'));
  assert.equal(inlineControls(rel, t).length, 6);
  const p = { x: 1, y: 0, ms: 0 };
  const pad = inlineTarget(rel, t, 'pulse', 2)!;
  assert.deepEqual(manualPoint(pad.sources, 'mouse', home, p), home);
  assert.deepEqual(manualPoint(pad.sources, 'trackpad', home, p), p);
  assert.deepEqual(manualPoint(undefined, 'mouse', home, p), p);
  const mix = inlineTarget(rel, t, 'pulse', 3)!;
  assert.deepEqual(manualPoint(mix.sources, 'wasd', home, p), { ...home, x: 1 });
  assert.deepEqual(manualPoint(mix.sources, 'trackpad', home, p), home);
  assert.deepEqual(manualPoint(inlineTarget(rel, t, 'pulse', 4)!.sources, 'mouse', home, p), { ...home, x: 1 });
  assert.deepEqual(manualPoint(inlineTarget(rel, t, 'pulse', 5)!.sources, 'wasd', home, p), p);
});

test('a beat in composition time survives skipped pictures, an offset and a late control', () => {
  const s = { x: 'trackpad', y: { type: 'beat', bpm: 120, offset: 0.25, decay: 0.25 } } as const;
  const path = sourcePoints(s, 1, 1000, 60, 0.5, []);
  const merged = clockTake(s, path, [home, { x: 1, y: 1, ms: 1000 }]);
  assert.deepEqual(
    merged.find((p) => p.ms === 250),
    { ms: 250, x: 0.625, y: 1 },
  );
  assert.equal(merged.find((p) => p.ms === 500)!.y, 0);
  assert.equal(merged.find((p) => p.ms === 750)!.y, 1);
  assert.equal(sourcePoints(s, 0, 1000, 60, 0.5, [])[0]!.y, 0);
});

test('MIDI CC filters by channel and controller, holds values, records two tracks and undoes once', async () => {
  const original = example('inputs');
  const { tree, sample, apply, undo, keys, read } = fixture(original);
  const s = inlineTarget(rel, tree(), 'meter/bar', 1)!.sources!;
  const event = { ms: 0, cc: 74, channel: 1, value: 127 };
  assert.equal(midiPoint(s, home, { ...event, channel: 2 }), home);
  assert.equal(midiPoint(s, home, { ...event, cc: 7 }), home);
  const target = await sample('meter/bar', 1, [
    { ...event, value: 0 },
    { ...event, ms: 500 },
    { ...event, ms: 750, channel: 2, value: 1 },
  ]);
  assert.equal(target.points[0]!.x, 0);
  assert.equal(target.points.find((p) => p.ms === 500)?.x, 1);
  assert.equal(target.points.at(-1)!.x, 1);
  await apply({ ...target, recorded: true });
  assert.equal(keys('bar', 'opacity').at(-1)!.value, 0.9);
  assert.equal(keys('pulse', 'opacity').at(-1)!.value, 0.2);
  await undo();
  assert.equal(read(), original);
  await assert.rejects(sample('meter/bar', 1, [{ ...event, ms: 100 }, event]));
  await assert.rejects(sample('meter/bar', 1, [{ ...event, value: 128 }]));
});

test('Audio RMS and BPM drive preview, one diamond, a compiled take and a single undo', async () => {
  const original = example('inputs').replace('duration={30}', 'duration={2}');
  const { dir, tree, sample, apply, read, undo, keys } = fixture(original);
  fs.mkdirSync(path.join(dir, 'media'), { recursive: true });
  execFileSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', 'aevalsrc=0.2*sin(2*PI*200*t)*lt(t\\,1):s=16000:d=2', path.join(dir, 'media/beat.wav')]);
  const target = await sample('pulse', 0);
  const first = target.points[0]!;
  assert.ok(Math.abs(first.x - 0.42426) < 0.001);
  assert.equal(first.y, 1);
  assert.equal(target.points.find((p) => p.ms === 1500)?.x, 0);
  assert.equal(target.points.find((p) => p.ms === 1500)?.y, 1);
  assert.equal(preview(inlineTarget(rel, tree(), 'pulse', 0)!, first)['lamp/opacity'], 1);
  await apply({ ...target, points: [first], keyTime: 0.5 });
  assert.equal(keys('lamp', 'opacity')[0]?.value, 1);
  await undo();
  assert.equal(read(), original);
  await apply({ ...target, recorded: true });
  for (const [t, expected] of [
    [0, 1],
    [0.4, 0.12],
    [0.5, 1],
    [1.5, 1],
  ] as const) {
    const props = await tsxProps(dir, rel, 'lamp', t);
    assert.ok(Array.isArray(props));
    assert.equal(props.find((p) => p.name === 'opacity')?.value, expected);
  }
  assert.equal(keys('pulse', 'radius').at(-1)!.value, 80);
  assert.equal(keys('bar', 'w').at(-1)!.value, 960);
  await undo();
  assert.equal(read(), original);
});

test('invalid sources cannot silently fall back to unrestricted gestures', () => {
  for (const source of [
    'keyboard',
    { type: 'midi', cc: 128 },
    { type: 'midi', channel: 0, cc: 1 },
    { type: 'beat', bpm: 0 },
    { type: 'beat', bpm: 80, decay: -1 },
    { type: 'audio', element: 'missing' },
    { type: 'audio', element: 'beat', file: '/tmp/a.wav' },
    { x: 'mouse', y: 'wasd' },
    { type: 'audio', element: 'beat' },
  ]) {
    const s = composition(
      [{ element: 'bar', source, type: 'slider', channels: [ch] }],
      '<Rect id="bar" w={90} h={20}/><Audio id="beat" src="media/../external.wav"/>',
    );
    assert.equal(inlineTarget(rel, parseTsx(s), 'bar'), null);
  }
});

test('independent composition and layer controls key and record at the source, remap, bake and undo', async () => {
  const { ctx, dir, tree, keys, read, pick, apply, undo, file } = fixture(example('controls'));
  const grouped = controlSections(rel, tree()).groups;
  assert.equal(grouped.get('')?.[0]?.title, 'Wind');
  assert.equal(grouped.get('badge')?.[0]?.title, 'Size');
  const render = async (times: number[]) => {
    const frames = await tsxBoxesAt(dir, rel, times);
    assert.ok('frames' in frames, JSON.stringify('diagnostics' in frames ? frames.diagnostics : []));
    return frames.frames.map((frame) =>
      [frame.find((x) => x.id === 'ring')!.w, frame.find((x) => x.id === 'ring')!.h, frame.find((x) => x.id === 'bar')!.h].map((v) => +v.toFixed(8)),
    );
  };
  assert.deepEqual(await render([0]), [[200, 140, 160]]);
  const draft = tsxPreview(dir, rel, parseTsx, previewTargets(grouped.get('')![0]!.at, 'wind', points[1]!));
  assert.ok('files' in draft);
  assert.match(draft.files[draft.entry]!, /value=\{1\}/);
  await apply({ ...(await pick('size')), keyTime: 1, points: [{ ...home, x: 0.75 }] });
  assert.equal(keys('size', 'value')[0]?.value, 0.75);
  await apply({ ...(await pick('wind')), recorded: true, points });
  const input = keys('wind', 'value');
  assert.ok(input.length >= 2);
  assert.equal(tsxParams(rel, tree()).params.filter((p) => ['Wind', 'Size'].includes(p.label)).length, 2);
  assert.equal(read().match(/prop\(/g)?.length, 3);
  assert.deepEqual(await render([3, 0]), [
    [320, 260, 40],
    [200, 260, 160],
  ]);
  const spec = { path: rel, element: 'wind', control: 0, perFrame: true };
  const plan = async () =>
    (await registry.run('control_bake_target', spec, ctx)) as { before: string; targets: { element: string; attr: string; keys: number }[] };
  const bake = (before: string) => registry.run('bake_control', { ...spec, before }, ctx);
  const old = await plan();
  assert.equal(old.targets.length, 2);
  fs.writeFileSync(file, read().replace("240 * prop('wind'", "120 * prop('wind'"));
  const linked = read();
  await assert.rejects(bake(old.before), /changed/);
  assert.equal(read(), linked);
  const times = Array.from({ length: 120 }, (_, i) => i / 30);
  const before = await render(times);
  assert.equal(before[90]![0], 200);
  const fresh = await plan();
  await bake(fresh.before);
  assert.equal(read().match(/prop\(/g)?.length, 1);
  assert.deepEqual(keys('wind', 'value'), input);
  assert.equal(keys('ring', 'w').length, 120);
  assert.equal(keys('bar', 'h').length, 120);
  const baked = await render(times);
  for (const [i, frame] of before.entries())
    for (const [j, n] of frame.entries()) assert.ok(Math.abs(n - baked[i]![j]!) < 0.001, `frame ${i}: ${frame} vs ${baked[i]}`);
  await assert.rejects(plan(), /No linked/);
  await undo();
  assert.equal(read(), linked);
});
test('control baking refuses a mixed dependency without writing a partial take', async () => {
  const { ctx, read } = fixture(example('controls').replace('1 - prop(', "prop('size', 'value') - prop("));
  const before = read();
  await assert.rejects(registry.run('control_bake_target', { path: rel, element: 'wind', control: 0 }, ctx), /other live dependencies/);
  assert.equal(read(), before);
});

test('a layer control preserves input keys outside a take and bakes only its own targets', async () => {
  const { ctx, tree, read, keys, pick, apply, undo } = fixture(example('controls'));
  await apply({ ...(await pick('size')), keyTime: 3.5, points: [{ ...home, x: 0.125 }] });
  await apply({ ...(await pick('size')), points, recorded: true });
  const source = keys('size', 'value');
  assert.deepEqual(source.at(-1), { at: 3.5, value: 0.125 });
  const spec = { path: rel, element: 'size', control: 1, perFrame: true };
  const { before } = (await registry.run('control_bake_target', spec, ctx)) as { before: string };
  const text = read();
  await registry.run('bake_control', { ...spec, before }, ctx);
  assert.equal(keys('ring', 'h').length, 120);
  assert.equal(keys('ring', 'h')[105]!.value, 110);
  assert.deepEqual(keys('size', 'value'), source);
  assert.equal(read().match(/prop\(/g)?.length, 2);
  assert.ok(controlSections(rel, tree()).groups.has('badge'));
  await undo();
  assert.equal(read(), text);
});

test('bake disambiguates a layer named like its composition and repeated node ids', async () => {
  const { ctx, tree } = fixture(
    example('controls').replace('id="controls"', 'id="badge"').replace('<Layer id="badge"', '<Rect id="ring" w={55} h={20} fill="red" /><Layer id="badge"'),
  );
  const spec = { path: rel, element: 'wind', control: 0 };
  const { before } = (await registry.run('control_bake_target', spec, ctx)) as { before: string };
  await registry.run('bake_control', { ...spec, before }, ctx);
  const direct = findElement(tree(), 'badge/ring'),
    node = findElement(tree(), 'badge/badge/ring');
  assert.ok('el' in direct && 'el' in node);
  assert.equal(direct.el.attrs.w, '{55}');
  assert.equal(controlSections(rel, tree()).groups.get('badge')?.[0]?.title, 'Size');
  assert.deepEqual(stopsOf(node.el.attrs.w!, 30), [{ at: 0, value: 200, ease: 'hold' }]);
});

test('fractional frame rates do not leak a threshold jump into the previous frame', async () => {
  const { ctx, dir } = fixture(
    example('controls')
      .replace('fps={30}', 'fps={29.97}')
      .replace('id="wind" value={0.5}', 'id="wind" value={[{at:0,value:0},{at:1,value:1}]}')
      .replace("80 + 240 * prop('wind', 'value')", "prop('wind','value') > 0.5 ? 10000 : 20"),
  );
  const read = async () => {
    const result = await tsxBoxesAt(
      dir,
      rel,
      [14, 15, 16].map((i) => (i * 1001) / 30000),
    );
    assert.ok('frames' in result);
    return result.frames.map((f) => f.find((e) => e.id === 'ring')!.w);
  };
  const before = await read();
  const spec = { path: rel, control: 0, element: 'wind' };
  const plan = (await registry.run('control_bake_target', spec, ctx)) as { before: string };
  await registry.run('bake_control', { ...spec, before: plan.before }, ctx);
  assert.deepEqual(await read(), before);
});

test('a delayed target at 29.97 fps keeps the first visible sample and each local hold', async () => {
  const control = { element: 'height', attr: 'value', scope: 'composition', type: 'slider', min: 0, max: 300, step: 1 };
  const { ctx, dir, keys } = fixture(
    composition(
      [control],
      `<Null id="height" value={[{at:0,value:160},{at:1,value:240}]} />
    <Rect id="letter" start={0.5} duration={2} w={t => prop("height","value") + t} h={10} fill="red" />`,
    ).replace('fps={30}', 'fps={29.97}'),
  );
  const spec = { path: rel, element: 'height', control: 0 };
  const read = async () => {
    const boxes = await tsxBoxesAt(
      dir,
      rel,
      Array.from({ length: 60 }, (_, i) => ((15 + i) * 1001) / 30000),
    );
    assert.ok('frames' in boxes);
    return boxes.frames.map((f) => f.find((e) => e.id === 'letter')!.w);
  };
  const live = await read();
  const plan = (await registry.run('control_bake_target', spec, ctx)) as { before: string; targets: { first: number; sampled: number; maxError: number }[] };
  assert.equal(plan.targets[0].first, 15);
  assert.equal(plan.targets[0].sampled, 60);
  assert.equal(plan.targets[0].maxError, 0);
  await registry.run('bake_control', { ...spec, before: plan.before }, ctx);
  assert.equal(keys('letter', 'w')[0].at, 0.0005);
  assert.deepEqual(await read(), live);
});

test('the control row and keyframe track share the public label and fall back to the title', () => {
  const control = { scope: 'composition', type: 'slider', element: 'wind', attr: 'value', min: -2, max: 4, step: 0.25, title: 'Strength' };
  for (const [label, expected] of [
    [' 风力 ', '风力'],
    ['  ', 'Strength'],
    ['a'.repeat(49), 'Strength'],
  ] as const) {
    const tree = parseTsx(composition([{ ...control, label }], '<Null id="wind" value={[{at:0,value:0},{at:1,value:1}]}/>'));
    assert.equal(controlSections(rel, tree).groups.get('')?.[0]?.title, expected);
    assert.equal(tsxParams(rel, tree).params.find((p) => p.name === 'wind/value')?.label, expected);
  }
});

test('a delayed jump bakes local time against a keyed composition control, previewing the verified result', async () => {
  const letter = `<Text id="letter" text="J" start={0.5} duration={2} size={100} color="black"
    y={t => { const phase = clamp(t - 0.2,0,1); return 540 - prop("height","value") * 4 * phase * (1 - phase); }}
    scaleY={t => { const phase = clamp(t - 0.2,0,1); return 1 + prop("height","value") / 2000 * 4 * phase * (1 - phase); }} />`;
  const control = { element: 'height', attr: 'value', scope: 'composition', type: 'slider', min: 0, max: 300, step: 1 };
  const { ctx, dir, file, read, keys, undo } = fixture(
    composition([control], '<Null id="height" value={[{at:0,value:160},{at:0.7,value:240,ease:"hold"}]}/>' + letter),
  );
  const original = read();
  const spec = { path: rel, element: 'height', control: 0 };
  const tolerances = { y: 0.25, scaleY: 0.002 };
  const plan = (opts: object = {}) =>
    registry.run('control_bake_target', { ...spec, ...opts }, ctx) as Promise<{
      before: string;
      targets: { keys: number; sampled: number; attr: 'y' | 'scaleY'; first: number; maxError: number; worstFrame: number }[];
    }>;
  const bake = (before: string, opts: object = {}) => registry.run('bake_control', { ...spec, ...opts, before }, ctx);
  const at = async (frame: number) => {
    const props = await tsxProps(dir, rel, 'letter', frame / 30);
    assert.ok(Array.isArray(props));
    return { y: Number(props.find((p) => p.name === 'y')?.value), scaleY: Number(props.find((p) => p.name === 'scaleY')?.value) };
  };
  const live: { y: number; scaleY: number }[] = [];
  for (let frame = 15; frame < 75; frame++) live.push(await at(frame));
  assert.equal(live[21].y, 300);
  assert.ok(Math.abs(live[21].scaleY - 1.12) < 1e-12);
  const dense = await plan({ perFrame: true });
  const exact = await plan();
  const preview = await plan({ tolerances });
  assert.equal(read(), original);
  assert.equal(preview.targets.length, 2);
  assert.ok(dense.targets.every((t) => t.keys === 60));
  assert.ok(exact.targets.every((t) => t.keys === 31 && t.maxError === 0));
  await assert.rejects(bake(preview.before), /changed/);
  await assert.rejects(plan({ tolerances: { typo: 1 } }), /No linked attribute/);
  await assert.rejects(plan({ perFrame: true, tolerances }), /perFrame/);
  assert.equal(read(), original);
  await bake(preview.before, { tolerances });
  const after: typeof live = [];
  for (let frame = 15; frame < 75; frame++) after.push(await at(frame));
  for (const target of preview.targets) {
    const { attr } = target;
    assert.equal(target.first, 15);
    assert.equal(target.sampled, 60);
    assert.equal(target.keys, keys('letter', attr).length);
    assert.ok(target.keys <= 5);
    assert.deepEqual(
      keys('letter', attr).map((k) => k.at),
      [0.2, 0.7, 1.2],
    );
    const errors: number[] = live.map((v, i) => Math.abs(v[attr] - after[i][attr]));
    assert.equal(Math.max(...errors), target.maxError);
    assert.equal(errors[target.worstFrame - 15], target.maxError);
    assert.ok(target.maxError <= tolerances[attr]);
    assert.ok(errors.every((e, i) => (i > 6 && i < 36) || e === 0));
  }
  assert.equal(keys('height', 'value').length, 2);
  await undo();
  assert.equal(read(), original);
  await bake(preview.before, { tolerances });
  const edited = read().replace('value: 300', 'value: 310');
  assert.notEqual(edited, read());
  fs.writeFileSync(file, edited);
  await assert.rejects(bake(preview.before, { tolerances }), /changed/);
  assert.equal(read(), edited);
});

test('a hold stays a step when fitting and repeated node ids resolve within their own layer', async () => {
  const source = example('controls')
    .replace('id="wind" value={0.5}', 'id="wind" value={[{at:0,value:0},{at:1,value:1}]}')
    .replace("80 + 240 * prop('wind', 'value')", "prop('wind','value') > 0.5 ? 10000 : 20")
    .replace('<Layer id="badge"', '<Rect id="ring" w={77} h={20} fill="red" /><Layer id="badge"');
  const { ctx, read, tree, undo } = fixture(source);
  const spec = { path: rel, element: 'wind', control: 0, tolerances: { w: 0.25, h: 0.25 } };
  const plan = (await registry.run('control_bake_target', spec, ctx)) as { before: string; targets: { attr: string; keys: number }[] };
  assert.equal(plan.targets.find((t) => t.attr === 'w')?.keys, 2);
  await registry.run('bake_control', { ...spec, before: plan.before }, ctx);
  const node = findElement(tree(), 'controls/badge/ring');
  assert.ok('el' in node);
  const keys = stopsOf(node.el.attrs.w!, 30)!;
  assert.equal(keys[1].ease, 'hold');
  assert.equal(keys[1].at, 0.533333);
  assert.equal(tree().root[0].children.find((n) => n.id === 'ring')!.attrs.w, '{77}');
  await undo();
  assert.equal(read(), source);
});

test('a long channel falls back to exact holds and a changed project configuration invalidates the preview', async () => {
  const source = example('controls')
    .replace('duration={4}', 'duration={18}')
    .replace('id="wind" value={0.5}', 'id="wind" value={[{at:0,value:0},{at:1,value:1}]}');
  const { ctx, dir, file, read, keys, undo } = fixture(source);
  const spec = { path: rel, element: 'wind', control: 0, tolerances: { w: 0.25 } };
  const plan = async () =>
    registry.run('control_bake_target', spec, ctx) as Promise<{
      before: string;
      targets: { attr: string; fallback: boolean; sampled: number; keys: number; maxError: number }[];
    }>;
  const { before, targets } = await plan();
  const width = targets.find((t) => t.attr === 'w')!;
  assert.equal(width.fallback, true);
  assert.equal(width.sampled, 540);
  assert.equal(width.keys, 31);
  assert.equal(width.maxError, 0);
  assert.equal(targets.find((t) => t.attr === 'h')?.fallback, false);
  fs.appendFileSync(path.join(dir, 'moga.json'), '\n');
  await assert.rejects(registry.run('bake_control', { ...spec, before }, ctx), /changed/);
  assert.equal(read(), source);
  await registry.run('bake_control', { ...spec, before: (await plan()).before }, ctx);
  assert.equal(keys('ring', 'w').length, width.keys);
  await undo();
  assert.equal(read(), source);
  const tooLong = source.replace('duration={18}', 'duration={601}');
  fs.writeFileSync(file, tooLong);
  await assert.rejects(plan(), /36000/);
  assert.equal(read(), tooLong);
});
