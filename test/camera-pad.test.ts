import { keyIndices, smoothTake, takeFrom } from '../core/tool-recording.ts';
import { stopsOf } from '../core/tsx-values.ts';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createContext } from '../ops/context.ts';
import { heard } from '../ops/live-sync.ts';
import { registry } from '../ops/registry.ts';
import { compileTsx, tsxBoxesAt, tsxProps } from '../ops/tsx-compile.ts';
import { readTsx } from '../ops/tsx-nodes.ts';
import { cameraAt } from '../core/tool-mapping.ts';
import { control, easeTo, preview, target, sliderOf, type ToolPanel } from '../core/tool-panel.ts';
import { cameraWheel, cameraKey, HOME, steering } from '../studio/features/camera-input.ts';
import { tmpProject, REPO } from './helpers.ts';

const readExample = (name: string) => fs.readFileSync(path.join(REPO, 'examples/camera-pad', name + '.tsx'), 'utf8');
const shot = readExample('shot'),
  pick = { element: 'rig', path: 'compositions/shot.tsx' };
function fixture(source = shot) {
  const dir = tmpProject(),
    ctx = createContext(dir),
    file = path.join(dir, pick.path);
  fs.writeFileSync(file, source);
  const run = <T = unknown>(name: string, i: object = {}) => registry.run(name, i, ctx) as Promise<T>;
  const put = (toolSource = readExample('orbit')) => run<ToolPanel>('put_tool_panel', { toolSource });
  const snapshot = async () => {
    const { before, revision } = await run<{ before: string; revision: string }>('tool_gesture_target', pick);
    return { ...pick, before, revision };
  };
  const tree = () => readTsx(dir, pick.path).tree;
  const props = async (t: number) => {
    const ps = await tsxProps(dir, pick.path, pick.element, t);
    assert(Array.isArray(ps));
    return Object.fromEntries(ps.map((p) => [p.name, p.value]));
  };
  return { dir, file, run, put, tree, snapshot, props, read: () => fs.readFileSync(file, 'utf8') };
}

test('two-finger deltas change both orbit angle and radius, WASD shares that pose', () => {
  const { tree } = fixture();
  const at = target(pick.path, tree(), pick.element, 'orbit')!;
  const move = (x: number, y: number, p = HOME) => cameraWheel(p, { delta: { x, y }, deltaMode: 'points' }, 400, 400);
  assert.deepEqual(move(50, 100), move(0, 100, move(50, 0)));
  assert.deepEqual(preview(at, move(100, 0)), { x: 1730, z: 0, focusDistance: 1200 });
  assert.deepEqual(preview(at, move(0, 200)), { x: 530, z: 2400, focusDistance: 2400 });
  const both = preview(at, move(100, 200));
  assert.deepEqual(both, { x: 2930, z: 0, focusDistance: 2400 });
  assert.deepEqual(cameraKey(cameraKey(HOME, 'w'), 's'), HOME);
  assert.deepEqual(cameraKey(cameraKey(HOME, 'a'), 'd'), HOME);
  assert.deepEqual(move(500, -600), { x: 1, y: 0, ms: 0 });
  assert.deepEqual(move(0, 0), HOME);
});

test('a fixed target stays centred through a diagonal orbit, including after panel removal and undo', async () => {
  const original = shot.replace('</Composition>', '<Ellipse id="pin" x={530} y={360} z={0} w={2} h={2} fill="#ffffff" /></Composition>');
  const { dir, put, run, read, snapshot, props, tree } = fixture(original);
  const { revision } = await put();
  const points = easeTo({ x: 0.625, y: 1, ms: 2000 });
  const at = target(pick.path, tree(), pick.element, 'orbit')!;
  await run('apply_tool_gesture', { ...(await snapshot()), points });
  await run('remove_tool_panel', { revision });
  assert.ok((await compileTsx(dir, pick.path)).composition);
  const times = [0, 0.5, 1, 1.5, 2];
  const result = await tsxBoxesAt(dir, pick.path, times);
  assert('frames' in result);
  for (const [i, frame] of result.frames.entries()) {
    const pin = frame.find((b) => b.id === 'pin')!;
    assert.ok(pin?.visible);
    for (const [dim, centre] of [640, 360].entries()) assert.ok(Math.abs(pin.quad.reduce((v, p) => v + p[dim]! / 4, 0) - centre) < 0.01);
    const t = times[i]!,
      pose = await props(t);
    const expected = preview(at, points[i * 15]!);
    for (const attr of ['x', 'z', 'focusDistance']) assert.ok(Math.abs(Number(pose[attr]) - expected[attr]!) < 0.001, attr);
    assert.equal(pose.lens, 1200);
  }
  await run('undo');
  assert.equal(read(), original);
});

test('a preset pull back produces parallax, with custom simultaneous focus and unmodified lens', async () => {
  const { dir, put, run, props, snapshot } = fixture();
  await put(readExample('panel'));
  await run('apply_tool_gesture', { ...(await snapshot()), points: 'pullBack' });
  const end = await props(2);
  assert.equal(end.z, 2400);
  assert.equal(end.x, 530);
  assert.equal(end.focusDistance, 2400);
  assert.equal(end.lens, 1200);
  const frames = await tsxBoxesAt(dir, pick.path, [0, 2]);
  assert('frames' in frames);
  const ratio = (id: string) => {
    const widths = frames.frames.map((frame) => {
      const b = frame.find((e) => e.id === id)!;
      return b.quad[1]![0] - b.quad[0]![0];
    });
    return widths[1]! / widths[0]!;
  };
  assert.ok(Math.abs(ratio('tower') - 0.5) < 1e-6);
  assert.ok(ratio('pine') < ratio('tower') && ratio('sun') > ratio('tower'));
});

test('camera cut uses composition time, caps duration and invalidates stale target data', async () => {
  const { tree, run, put, snapshot, props, file, read } = fixture(shot.replace('id="rig"', 'id="rig" start={1} duration={1}'));
  await put();
  assert.equal(cameraAt(tree(), 0), null);
  assert.equal(cameraAt(tree(), 1), 'rig');
  assert.equal(cameraAt(tree(), 2), null);
  const pin = await snapshot();
  await assert.rejects(run('apply_tool_gesture', { ...pin, points: easeTo({ x: 0.5, y: 1, ms: 1200 }) }));
  await run('apply_tool_gesture', { ...pin, points: 'pullBack' });
  assert.equal((await props(1)).z, 1200);
  assert.equal((await props(1.5)).z, Math.round(1200 * Math.sqrt(2) * 1e6) / 1e6);
  const next = await snapshot();
  const changed = read().replace(/target=\{\[530/, 'target={[550');
  assert.notEqual(changed, read());
  fs.writeFileSync(file, changed);
  await assert.rejects(run('apply_tool_gesture', { ...next, points: 'pullBack' }), /target changed/);
  assert.equal(read(), changed);
});

test('invalid channels, expression-driven rigs and flat cameras cannot be edited as orbits', () => {
  const link = { input: 'y', attr: 'z', by: 1200 };
  for (const channels of [
    [{ ...link, attr: 'id' }],
    [link, link],
    [{ ...link, by: Infinity }],
    [{ ...link, input: 'value' }],
    [{ ...link, method: 'edit' }],
    [],
  ])
    assert.throws(() => control({ version: 1, title: 'bad', mapping: { target: 'Camera', channels } }));
  for (const source of [
    shot.replace('lens={1200}', 'lens={0}'),
    shot.replace('x={530}', 'x={(t)=>t}'),
    shot.replace('target={[530, 360, 0]}', ''),
    shot.replace('y={360}', 'y={[{at:0,value:360},{at:1,value:460}]}'),
  ]) {
    const { tree } = fixture(source);
    assert.equal(target(pick.path, tree(), pick.element, 'orbit'), null);
  }
});

test('Studio receives successful replacements and removal even if file changes are coalesced', async () => {
  const { dir, put, run } = fixture();
  const files: string[] = [];
  const notify = (project: string, file: string) => {
    if (project === path.resolve(dir)) files.push(file);
  };
  heard.add(notify);
  try {
    await put();
    await assert.rejects(put('function panel(){return null}'));
    const { revision } = await put(readExample('panel'));
    await run('remove_tool_panel', { revision });
    assert.deepEqual(files, Array(3).fill('tool-panel.json'));
  } finally {
    heard.delete(notify);
  }
});

test('holding two keys accelerates continuously and coasts to rest without OS repeats', () => {
  const move = (dt: number) => {
    const d = steering();
    d.press('d');
    d.press('w');
    let p = HOME;
    const first = d.advance(p, dt);
    p = first;
    for (let i = 1; i < 400 / dt; i++) p = d.advance(p, dt);
    assert.ok((first.x - HOME.x) / dt < (p.x - HOME.x) / 400);
    d.release('d');
    d.release('w');
    const coast = d.advance(p, dt);
    assert.ok(coast.x > p.x && coast.y < p.y);
    p = coast;
    for (let i = 1; i < 800 / dt; i++) p = d.advance(p, dt);
    assert.equal(d.active(), false);
    d.press('s');
    d.clear();
    assert.deepEqual(d.advance(p, dt), p);
    return p;
  };
  assert.ok(Math.abs(move(10).x - move(40).x) < 0.0001);
});

test('recording follows the playback clock, filters jitter and keeps both endpoints and a long rest', () => {
  const take = takeFrom(HOME, 8000);
  for (let i = 1; i <= 500; i++) {
    const x = i < 125 ? 0.5 + i / 500 : i <= 375 ? 0.75 : 0.75 - (i - 375) / 500;
    take.sample(i * 16, { ...HOME, x, y: i < 125 ? 0.5 + (i % 2 ? 1 : -1) * 0.02 : 0.5 });
  }
  assert.equal(take.sample(8000, HOME, true), true);
  assert.equal(take.points.length, 501);
  const s = smoothTake(take.points);
  assert.deepEqual(s[0], HOME);
  assert.deepEqual(s.at(-1), { ...HOME, ms: 8000 });
  assert.ok(Math.abs(s[70]!.y - 0.5) < 0.003);
  assert.equal(s[250]!.x, 0.75);
  const keep = keyIndices(
    s,
    s.map((p) => ({ x: p.x, y: p.y })),
  );
  assert.ok(keep.length < 200);
  assert.ok(!keep.some((i) => s[i]!.ms > 2200 && s[i]!.ms < 5800));
  assert.equal(take.sample(100, HOME), true);
});

test('inline controls edit a long TSX take without a tool install, keep key times together and undo once', async () => {
  const { tree, run, dir, read, props, file } = fixture(readExample('inline'));
  const original = read();
  assert.deepEqual(sliderOf(tree(), 'badge/ring', 'w'), { min: 80, max: 440, step: 2 });
  assert.equal(sliderOf(tree(), 'badge/ring', 'h'), null);
  const { revision, before, recordMs } = await run<{ revision: string; before: string; recordMs: number }>('tool_gesture_target', { ...pick, inline: true });
  assert.equal(revision, 'inline');
  assert.equal(recordMs, 12000);
  const points = [HOME, { x: 0.625, y: 0.8, ms: 2100 }, { x: 0.625, y: 0.8, ms: 5200 }, { ...HOME, ms: 8000 }];
  const input = { ...pick, revision, before, points };
  await assert.rejects(run('apply_tool_gesture', input));
  await run('apply_tool_gesture', { ...input, recorded: true });
  const c = await compileTsx(dir, pick.path);
  assert.ok(c.composition, JSON.stringify(c.diagnostics));
  const pose = await props(4);
  assert.ok(Math.abs(Number(pose.x) - (640 + 1200 * 2 ** 0.6 * Math.SQRT1_2)) < 1);
  assert.equal((await props(8)).x, 640);
  const attrs = tree().root[0]!.children[0]!.attrs;
  const times = (name: string) => stopsOf(attrs[name]!, 30)!.map((s) => s.at);
  assert.deepEqual(times('x'), times('z'));
  assert.deepEqual(times('x'), times('focusDistance'));
  assert.ok(times('x').length < 150);
  await run('undo');
  assert.equal(read(), original);
  fs.writeFileSync(file, original.replace('"orbit"', '"dolly"'));
  await assert.rejects(run('apply_tool_gesture', { ...input, recorded: true }), /target changed/);
  fs.writeFileSync(file, original.replace('"orbit"', '"code"').replace('"step":2', '"step":0'));
  assert.equal(sliderOf(tree(), 'badge/ring', 'w'), null);
  await assert.rejects(run('apply_tool_gesture', { ...input, recorded: true }));
});

test('an agent can give one camera number a pad without replacing other axes', async () => {
  const source = readExample('inline').replace('"type":"orbit"', '"type":"pad","channels":[{"attr":"roll","by":30,"input":"x"}]');
  const { run, tree, props, read } = fixture(source);
  const { revision, before } = await run<{ revision: string; before: string }>('tool_gesture_target', { ...pick, inline: true });
  const settings = { ...pick, before, revision, recorded: true };
  await assert.rejects(run('apply_tool_gesture', { ...settings, points: [HOME, { ...HOME, y: 1, ms: 2000 }] }), /did not move/);
  assert.equal(read(), source);
  await run('apply_tool_gesture', { ...settings, points: [HOME, { ...HOME, x: 1, ms: 4000 }] });
  assert.equal((await props(2)).roll, 15);
  assert.equal(tree().root[0]!.children[0]!.attrs.z, '{1200}');
});
