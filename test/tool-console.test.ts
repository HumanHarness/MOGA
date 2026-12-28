import assert from 'node:assert/strict';
import { test } from 'node:test';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { tmpProject, REPO } from './helpers.ts';
import { registry } from '../ops/registry.ts';
import { createContext } from '../ops/context.ts';
import { readTsx } from '../ops/tsx-nodes.ts';
import { tsxProps } from '../ops/tsx-compile.ts';
import { findElement } from '../core/tsx-attr.ts';
import { stopsOf } from '../core/tsx-values.ts';
import { replacedKeys, controlSections, captureConsole, consolePlan, consolePreview, originOf, type ConsoleEdit } from '../core/tool-console.ts';
import type { MidiEvent } from '../core/tool-sources.ts';

const rel = 'compositions/console.tsx';
const example = (name: string) => fs.readFileSync(path.join(REPO, 'examples/camera-pad', name + '.tsx'), 'utf8');
const source = example('console').replace('duration={30}', 'duration={3}');
function fixture(text = source) {
  const dir = tmpProject(),
    ctx = createContext(dir),
    file = path.join(dir, rel);
  fs.writeFileSync(file, text);
  fs.writeFileSync(path.join(dir, 'compositions/pulse.tsx'), example('pulse'));
  const audio = () => {
    fs.mkdirSync(path.join(dir, 'media'), { recursive: true });
    execFileSync('ffmpeg', [
      '-v',
      'error',
      '-f',
      'lavfi',
      '-i',
      'aevalsrc=0.35*sin(2*PI*220*t)*(1+sin(2*PI*2*t)):s=16000:d=4',
      path.join(dir, 'media/beat.wav'),
    ]);
  };
  const read = () => fs.readFileSync(file, 'utf8');
  const tree = () => readTsx(dir, rel).tree;
  const plan = (track?: string) => consolePlan(rel, tree(), track);
  const keys = (element: string, attr: string) => {
    const found = findElement(tree(), element);
    assert.ok('el' in found);
    return stopsOf(found.el.attrs[attr]!, 30)!;
  };
  async function sample(track?: string, midi?: MidiEvent[]) {
    const { before, takes } = (await registry.run('tool_console_target', { path: rel, track, sample: true, midi }, ctx)) as ConsoleEdit;
    return { before, takes, track };
  }
  const apply = (edit: ConsoleEdit) => registry.run('apply_tool_console', { path: rel, ...edit }, ctx);
  const undo = () => registry.run('undo', {}, ctx);
  return { dir, file, read, keys, plan, audio, sample, apply, undo };
}

test('one clock captures manual and timed inputs despite dropped frames, one output can be retaken and undone', async () => {
  const f = fixture();
  f.audio();
  const p = f.plan(),
    full = await f.sample();
  assert.deepEqual(
    p.members.flatMap((m) => m.outputs.map((o) => o.name)),
    ['pulse/radius', 'pulse/spread', 'meter/bar/w', 'lamp/opacity', 'pulse/opacity', 'meter/bar/opacity'],
  );
  const origin = p.members.map(originOf);
  const capture = captureConsole(p, full.takes, origin);
  capture.tick(0, origin);
  const end = capture.tick(3000, [{ ms: 3000, x: 1, y: 0 }, origin[1]!, { ms: 3000, x: 0, y: 0.5 }], true);
  const targets = consolePreview(p, end);
  assert.equal(targets.pulse!.radius, 218);
  const takes = capture.finish();
  assert.equal(replacedKeys(p, takes), 0);
  assert.ok(takes[1]!.points.length > 80);
  await f.apply({ ...full, takes });
  const first = f.read();
  for (const m of p.members)
    for (const o of m.outputs) {
      const keys = f.keys(o.element, o.attr);
      assert.equal(keys[0]!.at, 0);
      assert.equal(keys.at(-1)!.at, 3);
    }
  assert.ok(f.keys('meter/bar', 'w').length > f.keys('pulse', 'radius').length);
  assert.ok(f.keys('lamp', 'opacity').every((k) => k.ease === 'hold'));
  for (const [t, value] of [
    [0, 1],
    [0.4, 0.12],
    [0.5, 1],
  ] as const) {
    const props = await tsxProps(f.dir, rel, 'lamp', t);
    assert.ok(Array.isArray(props));
    assert.equal(props.find((p) => p.name === 'opacity')?.value, value);
  }
  const solo = await f.sample('pulse/radius');
  const oldKeys = f.keys('pulse', 'radius');
  assert.equal(replacedKeys(f.plan(solo.track), solo.takes), oldKeys.length);
  assert.equal(
    replacedKeys(f.plan(solo.track), [
      {
        id: solo.takes[0]!.id,
        points: [
          { ms: 0, x: 0.5, y: 0.5 },
          { ms: 1000, x: 0.5, y: 0.5 },
        ],
      },
    ]),
    oldKeys.filter((k) => k.at <= 1).length,
  );
  assert.deepEqual(
    solo.takes.map((t) => t.id),
    ['motion'],
  );
  assert.deepEqual(f.plan(solo.track).members[0]!.at.sources, { x: 'mouse' });
  await assert.rejects(f.apply({ ...solo, track: undefined }), /changed/);
  solo.takes[0]!.points = [
    { ms: 0, x: 0.5, y: 0.5 },
    { ms: 1000, x: 0, y: 1 },
  ];
  await f.apply(solo);
  assert.notEqual(f.read(), first);
  const mask = (s: string) => s.replace(/radius=\{\[.*?\]\}/, '');
  assert.equal(mask(f.read()), mask(first));
  assert.equal(f.keys('pulse', 'radius').at(-1)!.value, 218);
  await f.undo();
  assert.equal(f.read(), first);
  await f.undo();
  assert.equal(f.read(), source);
});

test('a common recording range uses the local clock of each element and isolates a beat from a missing audio file', async () => {
  const f = fixture(
    source
      .replace('"title":"Live set"', '"from":0.75,"to":2.5')
      .replace('<Pulse id="pulse"', '<Pulse id="pulse" start={1} duration={2}')
      .replace('<Layer id="meter"', '<Layer id="meter" start={0.5} duration={2.5}'),
  );
  assert.equal(f.plan().start, 1);
  assert.equal(f.plan().recordMs, 1500);
  const beat = await f.sample('lamp/opacity');
  assert.equal(beat.takes.length, 1);
  assert.equal(beat.takes[0]!.points[0]!.y, 1);
  f.audio();
  await f.apply(await f.sample());
  for (const [element, attr, at] of [
    ['pulse', 'radius', 0],
    ['meter/bar', 'w', 0.5],
    ['lamp', 'opacity', 1],
  ] as const) {
    const keys = f.keys(element, attr);
    assert.equal(keys[0]!.at, at);
    assert.equal(keys.at(-1)!.at, at + 1.5);
  }
});

test('one event stream routes MIDI CC to two controls alongside audio and beat', async () => {
  const f = fixture(source.replace('"wasd"', '{"type":"midi","channel":1,"cc":74}').replace('"trackpad"', '{"type":"midi","channel":2,"cc":74}'));
  f.audio();
  const data = await f.sample(undefined, [
    { ms: 200, channel: 1, cc: 74, value: 127 },
    { ms: 600, channel: 2, cc: 74, value: 0 },
  ]);
  assert.equal(data.takes[0]!.points.at(-1)!.y, 0);
  assert.equal(data.takes[2]!.points.at(-1)!.x, 1);
  await f.apply(data);
  assert.equal(f.keys('pulse', 'opacity').at(-1)!.value, 1);
  assert.equal(f.keys('pulse', 'spread').at(-1)!.value, 50);
  assert.equal(f.keys('meter/bar', 'opacity').at(-1)!.value, 0.1);
});

test('invalid configurations, partial takes, clock drift and stale edits cannot overwrite a composition', async () => {
  for (const bad of [
    source.replace('"motion","rhythm"', '"motion","motion"'),
    source.replace('"motion","rhythm"', '"missing","rhythm"'),
    source.replace('"attr":"spread"', '"attr":"radius"'),
    source.replace('"title":"Live set"', '"from":4'),
  ])
    assert.throws(() => fixture(bad).plan());
  const f = fixture();
  assert.throws(() => f.plan('pulse/unknown'));
  f.audio();
  const all = await f.sample();
  await assert.rejects(f.apply({ ...all, takes: all.takes.slice(1) }));
  const drift = structuredClone(all);
  drift.takes[0]!.points.at(-1)!.ms--;
  await assert.rejects(f.apply(drift));
  const duplicate = structuredClone(all);
  duplicate.takes[1]!.id = 'motion';
  await assert.rejects(f.apply(duplicate));
  assert.equal(f.read(), source);
  fs.appendFileSync(f.file, '\n');
  await assert.rejects(f.apply(all), /changed/);
  assert.equal(f.read(), source + '\n');
});

test('orbit and a node slider share the clock while retaking only the camera x track', async () => {
  const f = fixture(
    example('inline')
      .replace('{"controls":[{"element":"rig"', '{"console":{"controls":["camera","ring"]},"controls":[{"id":"camera","source":"trackpad","element":"rig"')
      .replace('{"element":"badge/ring"', '{"id":"ring","source":"wasd","element":"badge/ring"'),
  );
  const data = await f.sample();
  data.takes[0]!.points[1] = { ms: 1500, x: 0.64, y: 0.39 };
  data.takes[1]!.points[1] = { ms: 1500, x: 0.22, y: 0.5 };
  await f.apply(data);
  const first = f.read();
  assert.ok(f.keys('rig', 'focusDistance').length >= 2);
  const solo = await f.sample('rig/x');
  solo.takes[0]!.points[1] = { ms: 1500, x: 0.4, y: 0.5 };
  await f.apply(solo);
  const mask = (s: string) => s.replace(/\bx=\{\[.*?\]\}/, '');
  assert.notEqual(first, f.read());
  assert.equal(mask(first), mask(f.read()));
});

test('the same properties tree separates camera controls from a layer slider and keeps a linked console together', () => {
  function sections(text: string) {
    const { dir } = fixture(text);
    return controlSections(rel, readTsx(dir, rel).tree);
  }
  const inline = sections(example('inline'));
  assert.equal(inline.consoleLayer, null);
  assert.equal(inline.groups.has(''), false);
  assert.deepEqual(
    inline.groups.get('rig')?.map((it) => it.element),
    ['rig'],
  );
  assert.deepEqual(
    inline.groups.get('badge')?.map((it) => it.element),
    ['badge/ring'],
  );
  const linked = sections(example('linked'));
  assert.deepEqual(
    linked.groups.get('')?.map((it) => it.title),
    ['Pulse + meter', 'Balance'],
  );
  const all = sections(source);
  assert.equal(all.consoleLayer, '');
  assert.equal(all.groups.size, 0);
  const local = sections(
    source.replace('["motion","rhythm","light"]', '["rhythm"]').replace('"element":"lamp","attr":"opacity"', '"element":"bar","attr":"opacity"'),
  );
  assert.equal(local.consoleLayer, 'meter');
  assert.deepEqual(
    local.groups.get('')?.map((it) => it.element),
    ['pulse'],
  );
  assert.deepEqual(
    local.groups.get('pulse')?.map((it) => it.element),
    ['pulse'],
  );
});

test('a stationary retake replaces the inclusive interval only and Undo restores its original bytes', async () => {
  const text = source
    .replace('"title":"Live set"', '"from":1,"to":2')
    .replace('radius={128}', 'radius={[{at:0,value:110},{at:1,value:128},{at:1.5,value:178},{at:2,value:190},{at:2.5,value:150}]}');
  const f = fixture(text);
  const edit = await f.sample('pulse/radius');
  assert.equal(replacedKeys(f.plan(edit.track), edit.takes), 3);
  assert.equal(f.read(), text);
  await f.apply(edit);
  const keys = f.keys('pulse', 'radius');
  assert.deepEqual(
    keys.map((k) => [k.at, k.value]),
    [
      [0, 110],
      [1, 128],
      [2, 128],
      [2.5, 150],
    ],
  );
  await f.undo();
  assert.equal(f.read(), text);
});
