// move_camera and look_at (ops/registry/tsx-camera-moves.ts) and their geometry (core/camera-moves.ts), issue 1639.
import { test } from 'node:test';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { createMcpServer } from '../mcp/server.ts';
import type { CameraPlan } from '../core/parent-space.ts';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { tsxBoxesAt } from '../ops/tsx-compile.ts';
import { tmpProject } from './helpers.ts';
import { registry } from '../ops/registry.ts';
import { createContext } from '../ops/context.ts';
import { ahead, anglesOf, axesOf, axesOfPose, dolly, dollyBy, lookAt, moved, orbit, ownOf, pan, type Pose, type Vec } from '../core/camera-moves.ts';

const near = (a: number, b: number, eps = 1e-6) => assert.ok(Math.abs(a - b) < eps, `${a} is not ${b}`);
const nearVec = (a: readonly number[], b: readonly number[], eps = 1e-6) => a.forEach((v, k) => near(v, b[k]!, eps));
/** A point as the camera sees it: right, down and ahead of its eye. */
const seen = (p: Pose, q: Vec) => {
  const v: Vec = [q[0] - p.eye[0], q[1] - p.eye[1], q[2] - p.eye[2]];
  return axesOfPose(p).map((a) => a[0] * v[0] + a[1] * v[1] + a[2] * v[2]);
};

test("the axes are the engine's: not turned it looks along −z, rotateY turns it right, rotateX up", () => {
  nearVec(axesOf(0, 0).flat(), [1, 0, 0, 0, 1, 0, 0, 0, -1]);
  nearVec(axesOf(90, 0)[2], [1, 0, 0]);
  nearVec(axesOf(0, 90)[2], [0, -1, 0]);
  const a = anglesOf(axesOf(30, -20)[2]);
  near(a.yaw, 30);
  near(a.pitch, -20);
});

test('an orbit keeps the point it turns about where the camera saw it, and turns the camera by as much', () => {
  const p: Pose = { eye: [640, 360, 1000], rotateY: 10, rotateX: 5, target: null };
  for (const about of [ahead(p, 1000), [800, 200, -300] as Vec]) {
    const q = orbit(p, { yaw: 40, pitch: -25 }, about);
    nearVec(seen(q, about), seen(p, about));
    near(q.rotateY, 50);
    near(q.rotateX, -20);
  }
  // never over the top
  assert.ok(orbit(p, { yaw: 0, pitch: 200 }, ahead(p, 1000)).rotateX <= 89 + 1e-9);
});

test('a two-node camera orbits about its target and keeps aiming at it', () => {
  const p: Pose = { eye: [640, 360, 1000], rotateY: 0, rotateX: 0, target: [640, 360, 0] };
  const q = orbit(p, { yaw: 90, pitch: 0 }, [0, 0, 0]);
  nearVec(q.eye, [-360, 360, 0]);
  nearVec(axesOfPose(q)[2], [1, 0, 0]);
  assert.deepEqual(q.target, p.target);
});

test('pan moves the eye and target along its own axes, dolly along where it looks, short of a target', () => {
  const p: Pose = { eye: [0, 0, 500], rotateY: 90, rotateX: 0, target: null };
  // turned right, its own right is +z and forward +x
  nearVec(pan(p, 10, 20).eye, [0, 20, 510]);
  // rolled 90°, the frame's right is its own down
  nearVec(pan(p, 10, 0, 90).eye, [0, 10, 500]);
  nearVec(dolly(p, 100).eye, [100, 0, 500]);
  const two: Pose = { eye: [0, 0, 500], rotateY: 0, rotateX: 0, target: [0, 0, 0] };
  nearVec(pan(two, 5, 0).target!, [5, 0, 0]);
  assert.throws(() => dolly(two, 600), /would pass the camera's target/);
});

test('a dolly tool drag goes by halvings of the distance to what the camera frames, so it never passes it', () => {
  const one: Pose = { eye: [0, 0, -2666], rotateY: 0, rotateX: 0, target: null };
  const rig = (pose: Pose) => ({ pose, chain: [], roll: 0, lens: 2666 });
  assert.equal(dollyBy(rig(one), 1), 1333);
  assert.equal(dollyBy(rig(one), -1), -2666);
  const two: Pose = { eye: [0, 0, 500], rotateY: 0, rotateX: 0, target: [0, 0, 100] };
  assert.equal(dollyBy(rig(two), 2), 300);
  // four frames dragged, it still stops short of the target
  dolly(two, dollyBy(rig(two), 8));
});

test("look_at turns a one-node camera to the point and moves a two-node one's target there", () => {
  const p: Pose = { eye: [0, 0, 500], rotateY: 0, rotateX: 0, target: null };
  const q = lookAt(p, [500, 0, 0]);
  near(q.rotateY, 45);
  nearVec(seen(q, [500, 0, 0]).slice(0, 2), [0, 0]);
  assert.deepEqual(lookAt({ ...p, target: [0, 0, 0] }, [1, 2, 3]).target, [1, 2, 3]);
});

const film = `export default (
  <Composition id="film" width={1280} height={720} fps={30} duration={8}>
    <Rect id="ground" w={1280} h={720} x={640} y={360} fill="#101820" />
    <Rect id="card" w={200} h={100} x={300} y={200} z={-100} fill="#f5a524" />
  </Composition>
);
`;

function project(extra = '') {
  const dir = tmpProject();
  fs.mkdirSync(path.join(dir, 'compositions'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'compositions', 'film.tsx'), film.replace('</Composition>', extra + '</Composition>'));
  const ctx = createContext(dir);
  const run = (op: string, i: Record<string, unknown>): Promise<any> => registry.run(op, i, ctx);
  const text = () => fs.readFileSync(path.join(dir, 'compositions', 'film.tsx'), 'utf8');
  return { run, text, dir, ctx };
}

/** 50 mm on a 36 mm film across 1280 px. */
const LENS = (1280 * 50) / 36;

test('move_camera moves the camera filming at that moment, one change each, a keyframe where it has them', async () => {
  const { run, text } = project();
  await assert.rejects(run('move_camera', { composition: 'film', dolly: 100 }), /no camera films/);
  await run('add_camera', { composition: 'film' });
  const d = await run('move_camera', { composition: 'film', dolly: 100 });
  nearVec(d.eye, [640, 360, +(LENS - 100).toFixed(4)], 1e-3);
  assert.match(text(), new RegExp(`z=\\{${+(LENS - 100).toFixed(4)}\\}`));
  await run('move_camera', { composition: 'film', pan: { x: 40, y: -20 } });
  assert.match(text(), /x=\{680\}/);
  assert.match(text(), /y=\{340\}/);
  // an orbit about the plane drawn at life size turns it and swings it round
  const o = await run('move_camera', { composition: 'film', orbit: { x: 30, y: 0 } });
  near(o.rotateY, 30);
  assert.match(text(), /rotateY=\{30\}/);
  // with keyframes on x, a pan keys x at that moment: 650 there, and 10 along its right, turned 30°
  await run('set_tsx_attr', { path: 'compositions/film.tsx', element: 'camera', attr: 'x', value: '{[{ at: 0, value: 600 }, { at: 4, value: 700 }]}' });
  await run('move_camera', { composition: 'film', at: 2, pan: { x: 10, y: 0 } });
  assert.match(text(), /\{at: 2, value: 658\.6603\}/);
  await assert.rejects(run('move_camera', { composition: 'film', pan: { x: 1, y: 1 }, dolly: 3 }), /one of orbit, pan or dolly/);
  for (let k = 0; k < 6; k++) await run('undo', {});
  assert.equal(text(), film);
});

test('move_camera works a parented camera out through its parent and writes its own values', async () => {
  const { run, text } = project();
  await run('add_null', { composition: 'film', id: 'rig', x: 640, y: 360 });
  await run('add_camera', { composition: 'film' });
  await run('set_props', { composition: 'film', element: 'rig', props: { rotate: 90, scale: 2 } });
  await run('set_parent', { composition: 'film', element: 'camera', parent: 'rig', keep: false });
  // its own (640, 360) is at (640 − 720, 360 + 1280) in the container; turned 90° with the rig, the frame's right is the
  // container's down, and 100 px there is 50 along its own x at the rig's scale of 2
  const r = await run('move_camera', { composition: 'film', pan: { x: 100, y: 0 } });
  nearVec(r.eye.slice(0, 2), [640 - 720, 360 + 1280 + 100]);
  assert.match(text(), /<Camera id="camera"[^>]*x=\{690\}/);
});

test('look_at aims the camera at the centre of the layers, and refuses one that is not beside it', async () => {
  const { run, text } = project();
  await run('add_camera', { composition: 'film' });
  const r = await run('look_at', { composition: 'film', elements: ['card'] });
  nearVec(r.at, [300, 200, -100]);
  const dz = -100 - LENS;
  near(r.rotateY, +((Math.atan2(300 - 640, -dz) * 180) / Math.PI).toFixed(4), 1e-3);
  assert.match(text(), /rotateX=\{/);
  await run('set_tsx_attr', { path: 'compositions/film.tsx', element: 'camera', attr: 'target', value: '{[640, 360, 0]}' });
  await run('look_at', { composition: 'film', elements: ['card', 'ground'] });
  assert.match(text(), /target=\{\[470, 280, -50\]\}/);
  await assert.rejects(run('look_at', { composition: 'film', elements: ['nobody'] }), /not a layer beside the camera/);
});

test("camera_rig gives what the preview's camera tool needs to draw a move exactly as move_camera writes it", async () => {
  const { run } = project();
  await run('add_null', { composition: 'film', id: 'rig', x: 640, y: 360 });
  await run('add_camera', { composition: 'film' });
  await run('set_props', { composition: 'film', element: 'rig', props: { rotate: 30, scale: 1.5 } });
  await run('set_parent', { composition: 'film', element: 'camera', parent: 'rig', keep: false });
  const rig = await run('camera_rig', { composition: 'film', at: 1 });
  assert.equal(rig.id, 'camera');
  assert.equal(rig.chain.length, 1);
  near(rig.roll, 30);
  for (const m of [{ orbit: { x: 20, y: -10 } }, { pan: { x: 30, y: 40 } }, { dolly: 120 }]) {
    const now = await run('camera_rig', { composition: 'film', at: 1 });
    const drawn = moved(now, m);
    const written = await run('move_camera', { composition: 'film', at: 1, ...m });
    nearVec(written.eye, drawn.eye, 1e-3);
    near(written.rotateY, drawn.rotateY, 1e-3);
    // and the stage is tuned to the camera's own values, through the rig it follows
    nearVec(ownOf(now, drawn).eye, ownOf(await run('camera_rig', { composition: 'film', at: 1 }), drawn).eye, 1e-3);
  }
});

test('a turned Null carries a keyed orbit, measured against the projected corners in the format engine', async () => {
  const { run, dir } = project(`<Null id="root" x={640} y={360} rotateX={-12} rotate={7} scale={1.1} />
    <Null id="pivot" parent={ref("root")} rotateY={[{at:0,value:-35},{at:1,value:40}]} scaleZ={1.6}/>
    <Camera id="cam" parent="pivot" lens={800} roll={8} rotateX={3} rotateY={-5} />`);
  const times = [1, 0, 0.5, 1];
  const boxes = await tsxBoxesAt(dir, 'compositions/film.tsx', times);
  assert.ok('frames' in boxes);
  for (const [i, at] of times.entries()) {
    const rig = await run('camera_rig', { composition: 'film', at });
    assert.equal(rig.chain.length, 2);
    const quad = boxes.frames[i]!.find((b) => b.id === 'card')!.quad;
    const theta = (-rig.roll * Math.PI) / 180;
    for (const [j, [x, y]] of (
      [
        [200, 150],
        [400, 150],
        [400, 250],
        [200, 250],
      ] as const
    ).entries()) {
      const [a, b, d] = seen(rig.pose, [x, y, -100]) as Vec;
      const k = rig.lens / d;
      nearVec(quad[j]!, [640 + k * (a * Math.cos(theta) - b * Math.sin(theta)), 360 + k * (a * Math.sin(theta) + b * Math.cos(theta))], 1e-5);
    }
  }
  for (const m of [{ orbit: { x: 12, y: 8 } }, { pan: { x: 15, y: 24 } }, { dolly: 17 }]) {
    const args = { composition: 'film', at: 0.5 };
    const rig = await run('camera_rig', args);
    const expected = moved(rig, m);
    await run('move_camera', { ...args, ...m });
    const actual = await run('camera_rig', args);
    nearVec(actual.pose.eye, expected.eye, 0.001);
    nearVec(axesOfPose(actual.pose).flat(), axesOfPose(expected).flat(), 0.00001);
    near(actual.roll, rig.roll, 0.001);
  }
});

test('keep preserves camera framing and the child plane when attaching and detaching across 3D parents', async () => {
  const { run, dir, text } = project(`<Null id="pivot" x={640} y={360} rotateX={24} rotateY={-32} rotate={19} scaleZ={2} scale={1.25} />
    <Null id="zero" scaleZ={0} />
    <Camera id="cam" x={640} y={360} lens={900} />`);
  const corners = async () => {
    const b = await tsxBoxesAt(dir, 'compositions/film.tsx', [0]);
    assert.ok('frames' in b);
    return b.frames[0]!.find((q) => q.id === 'card')!.quad.flat();
  };
  const original = await corners();
  for (const parent of ['pivot', null])
    for (const element of ['cam', 'card']) {
      await run('set_parent', { composition: 'film', element, parent });
      nearVec(await corners(), original, 0.005);
      nearVec((await run('camera_rig', { composition: 'film' })).pose.eye, [640, 360, 900], 0.001);
    }
  const before = text();
  await assert.rejects(run('set_parent', { composition: 'film', element: 'cam', parent: 'zero' }), /zero scale/);
  assert.equal(text(), before);
});

test('a two-node camera keeps its target in container space as the parent turns', async () => {
  const { run } = project(`<Null id="pivot" x={640} y={360} rotateY={45} scaleZ={2} />
    <Camera id="cam" parent="pivot" target={[640,360,0]} lens={600} z={300} />`);
  const { pose } = await run('camera_rig', { composition: 'film' });
  nearVec(pose.eye, [640 + 300 * Math.SQRT2, 360, 300 * Math.SQRT2]);
  nearVec(seen(pose, [640, 360, 0]), [0, 0, 600]);
});

test('a position triple stays one triple when reparenting a camera', async () => {
  const { run, text } = project(`<Null id="pivot" x={640} y={360} rotateY={30} scaleZ={2} />
    <Camera id="cam" position={[640,360,900]} lens={900} />`);
  const result = await run('set_parent', { composition: 'film', element: 'cam', parent: 'pivot' });
  assert.ok(result.kept.includes('position'));
  assert.match(text(), /position=\{\[/);
  const { pose } = await run('camera_rig', { composition: 'film' });
  nearVec(pose.eye, [640, 360, 900], 0.001);
});

test('Camera cuts share the timeline and named edits leave the filming camera alone', async () => {
  const { run, text } = project(`
<Null id="pivot" x={640} y={360} scaleZ={2}/>
<Camera id="a" parent="pivot" duration={3} position={[0,0,600]} rotateY={[{at:0,value:0},{at:2,value:20}]} lens={600} focusDistance={440}/>
<Camera id="b" start={1} duration={1} target={[640,360,0]} lens="50mm" shutter={120}/>
`);
  const read = (frame: number, element?: string) => run('get_composition', { name: 'film', cameras: true, frame, ...(element ? { element } : {}) });
  for (const [frame, id] of [
    [29, 'a'],
    [30, 'b'],
    [59, 'b'],
    [60, 'a'],
    [89, 'a'],
    [90, null],
  ] as const)
    assert.equal((await read(frame)).active, id);
  const {
    cameras: [a, b],
    gaps,
  } = await read(45);
  assert.deepEqual(a.span, [0, 90]);
  assert.deepEqual(a.effective, [
    [0, 30],
    [60, 90],
  ]);
  assert.deepEqual(gaps, [[90, 240]]);
  assert.equal(a.parent, 'pivot');
  nearVec(a.local.position, [0, 0, 600]);
  nearVec(a.world.eye, [640, 360, 1200]);
  near(a.local.rotateY, 15);
  nearVec(b.local.target, [640, 360, 0]);
  near(b.local.lens, LENS);
  const rows = await run('timeline_rows', { composition: 'film' });
  assert.deepEqual(rows.rows.find((r: { id: string }) => r.id === 'a').tsx.filming, a.effective);
  await assert.rejects(read(45, 'missing'), /Choose a, b/);
  const edit = (e: Record<string, unknown>) => run('edit_elements', { composition: 'film', elements: [{ element: 'a', ...e }] });
  await edit({ props: { lens: 850 } });
  const selected = await read(45, 'a');
  assert.equal(selected.active, 'b');
  assert.equal(selected.cameras[0].local.lens, 850);
  near(selected.cameras[0].local.rotateY, 15);
  assert.deepEqual((await read(45, 'b')).cameras[0], b);
  await edit({
    start: '2f',
    end: '89f',
    keyframes: {
      position: [
        { t: 0, v: [0, 0, 500] },
        { t: 2, v: [0, 0, 700] },
      ],
      rotateX: [
        { t: 0, v: 0 },
        { t: 2, v: 10 },
      ],
    },
  });
  const trimmed = (await read(30, 'a')).cameras[0];
  assert.deepEqual(trimmed.span, [2, 89]);
  assert.deepEqual(trimmed.effective, [
    [2, 30],
    [60, 89],
  ]);
  assert.ok(trimmed.local.position[2] > 500 && trimmed.local.position[2] < 700);
  assert.deepEqual((await read(45, 'b')).cameras[0], b);
  await edit({ order: 'front' });
  assert.equal((await read(45)).active, 'a');
  await run('set_layers', { composition: 'film', elements: ['a'], off: true });
  assert.equal((await read(45)).active, 'b');
  assert.equal((await read(60)).active, null);
  assert.match(text(), /shutter=\{120\}/);
});

test('a one-frame trim resumes the lower camera and a hidden layer cannot catch a move', async () => {
  const { run } = project('<Camera id="wide" lens={640}/><Camera id="close" lens={1000} start={1} duration={1}/>');
  await run('trim_elements', { composition: 'film', elements: ['close'], edge: 'tail', to: '59f' });
  const plan = await run('get_composition', { name: 'film', cameras: true, frame: 59 });
  assert.equal(plan.active, 'wide');
  assert.deepEqual(plan.cameras[1].effective, [[30, 59]]);
  await run('set_layers', { composition: 'film', elements: ['close'], off: true });
  const rig = await run('camera_rig', { composition: 'film', at: 1.5 });
  assert.equal(rig.camera, 'wide');
  const detail = await run('get_composition', { name: 'film', cameras: true, element: 'close', frame: 45 });
  assert.equal(detail.cameras[0].off, true);
  assert.deepEqual(detail.cameras[0].effective, []);
});

test('a path Camera rejects conflicting edits and manual moves without dropping keys', async () => {
  const { run, text } = project(`<Camera id="auto" lens={700} position={[{at:0,value:[0,0,900]},{at:2,value:[100,0,800]}]} orient="path" />`);
  const args = { composition: 'film', camera: 'auto', at: 0.5 };
  const before = text();
  const input = { path: 'compositions/film.tsx', element: 'auto', attr: 'target', value: '{[640, 360, 0]}' };
  await assert.rejects(run('set_tsx_attr', input), /remove target/i);
  await assert.rejects(run('move_camera', { ...args, pan: { x: 12, y: 0 } }), /follows its path/);
  await assert.rejects(run('look_at', { ...args, elements: ['card'] }), /follows its path/);
  assert.equal(text(), before);
  const pose = await run('camera_rig', args);
  near(pose.pose.rotateY, 45);
  const { path, ...set } = input;
  await run('set_tsx_attrs', { path, sets: [set, { element: 'auto', attr: 'orient', value: null }] });
  const switched = await run('get_composition', { name: 'film', cameras: true, frame: 15 });
  assert.equal(switched.cameras[0].local.orient, null);
  assert.deepEqual(switched.cameras[0].local.target, [640, 360, 0]);
  await run('undo', {});
  assert.equal(text(), before);
});

test('MCP and all built-in modes can switch a covered camera to path and link its orientation', async () => {
  for (const mode of ['external', 'design', 'compose', 'edit'] as const) {
    const { ctx, dir } = project(`<Camera id="walk" lens={800} target={[640,360,0]} position={[{at:0,value:[600,360,800]},{at:2,value:[700,360,700]}]}/>
      <Camera id="cut" start={1} duration={1} lens={600} />`);
    const by =
      mode === 'external' ? undefined : { chat: ctx.chats.create({ engine: 'api', ...(mode === 'design' ? {} : { mode }) }, 'film').id, message: 'test' };
    const { server } = createMcpServer(ctx, by ? { by } : {});
    const client = new Client({ name: 'camera', version: '1' });
    const [a, b] = InMemoryTransport.createLinkedPair();
    try {
      await server.connect(a);
      await client.connect(b);
      const { tools } = await client.listTools();
      const call = async (name: string, input: Record<string, unknown>) => {
        const res = await client.callTool(tools.some((t) => t.name === name) ? { name, arguments: input } : { name: 'run', arguments: { name, input } });
        assert.ok(!res.isError, mode + ' ' + name + ' ' + JSON.stringify(res.content));
        const part = Array.isArray(res.content) && res.content[0];
        assert.equal(part.type, 'text');
        return String(part.text);
      };
      const element = 'walk',
        composition = 'film';
      // a conversation in no mode (design) edits the composition's file with its own Edit tool; the others by operation
      if (mode === 'design') {
        const file = path.join(dir, 'compositions', 'film.tsx');
        fs.writeFileSync(file, fs.readFileSync(file, 'utf8').replace('target={[640,360,0]}', 'orient="path"'));
      } else await call('edit_elements', { composition, elements: [{ element, props: { orient: 'path', target: null } }] });
      const plan = JSON.parse(await call('get_composition', { name: composition, frame: 45, element, cameras: true })) as CameraPlan;
      assert.equal(plan.active, 'cut');
      assert.deepEqual(
        plan.cameras.map((c) => c.id),
        [element],
      );
      const { local, world } = plan.cameras[0]!;
      assert.equal(local.orient, 'path');
      assert.equal(local.target, null);
      nearVec(world.forward, [Math.SQRT1_2, 0, -Math.SQRT1_2]);
      assert.match(await call('link', { composition, element, attr: 'orient', t: 1.5 }), /attr=orient/);
    } finally {
      await client.close();
      await server.close();
      await ctx.renderer.close();
    }
  }
});
