// A Camera that follows a layer through a spring (issue 627): the switch planned in core/camera-follow.ts and written
// by move_camera { follow } (ops/registry/tsx-camera-follow.ts), read by camera_rig against the engine's eye
// (engine/format/src/format/follow.rs), and the camera tools moving a following camera's offset.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { followOf, followPlan, parkedOf } from '../core/camera-follow.ts';
import { createContext, type Context } from '../ops/context.ts';
import { registry } from '../ops/registry.ts';
import { parseTsx, printTsx } from '../ops/tsx-parse.ts';
import { readTsx } from '../ops/tsx-nodes.ts';
import type { CameraPlan } from '../core/parent-space.ts';
import type { FollowRead } from '../ops/registry/tsx-camera-follow.ts';
import { tmpProject } from './helpers.ts';

const SOURCE = `export default (<Composition id="film" width={640} height={360} fps={30} duration={4}>
  <Rect id="carrier" x={[{at:0,value:100},{at:1,value:100},{at:2,value:500,ease:"inOut"}]} y={180} w={40} h={40} fill="#ff957d" />
  <Group id="g"><Rect id="inner" x={300} y={100} w={20} h={20} fill="#9caeff" /></Group>
  <Camera id="cam" lens={600} x={[{at:0,value:320},{at:0.05,value:321},{at:0.1,value:323}]} y={180} z={600} />
</Composition>);`;
const FILE = 'compositions/film.tsx';

function project(src = SOURCE): { dir: string; ctx: Context } {
  const dir = tmpProject();
  fs.writeFileSync(path.join(dir, FILE), printTsx(parseTsx(src)));
  return { dir, ctx: createContext(dir) };
}
const text = (dir: string) => fs.readFileSync(path.join(dir, FILE), 'utf8');
const cam = (dir: string) => readTsx(dir, FILE).tree.root[0]!.children.find((e) => e.id === 'cam')!;
const cuts = async (ctx: Context, at: number) =>
  (await registry.run('camera_rig', { composition: 'film', cuts: true, at }, ctx)) as CameraPlan & { follow: FollowRead[] };

test('the plan parks the place, starts centred, and brings the place back whole', () => {
  const el = parseTsx(SOURCE).root[0]!.children.find((e) => e.id === 'cam')!;
  const on = followPlan(el, 'carrier', ['carrier', 'g', 'inner'], null);
  assert.ok(!('why' in on));
  assert.deepEqual(on.attrs, { follow: "{ref('carrier')}", position: null, x: null, y: null, z: null });
  assert.deepEqual(Object.keys(on.parked!), ['x', 'y', 'z']);
  const following = { ...el, attrs: { lens: el.attrs.lens!, follow: "{ref('carrier')}" }, lead: [`moga-parked follow place ${JSON.stringify(on.parked)}`] };
  assert.deepEqual(parkedOf(following), on.parked);
  const off = followPlan(following, null, [], null);
  assert.ok(!('why' in off));
  assert.equal(off.attrs.x, el.attrs.x);
  assert.equal(off.parked, null);
  // a spring by feel; the default is left unwritten
  const springy = followPlan(following, { on: 'carrier', bounce: 0.3, duration: 0.8 }, ['carrier'], null);
  assert.ok(!('why' in springy) && springy.attrs.followSpring === '{{bounce: 0.3, duration: 0.8}}');
  for (const [to, code] of [
    ['cam', 'camera/follow_target'],
    ['nope', 'camera/follow_target'],
    [{ on: 'carrier', bounce: 1 }, 'camera/follow_written'],
  ] as const) {
    const r = followPlan(el, to, ['carrier'], null);
    assert.ok('why' in r && r.code === code, JSON.stringify(r));
  }
  const parented = { ...el, attrs: { ...el.attrs, parent: '"g"' } };
  assert.equal((followPlan(parented, 'carrier', ['carrier'], null) as { code: string }).code, 'camera/follow_written');
  assert.equal(followOf(el).offset, 'keys');
});

test('move_camera follows a layer: the engine draws the eye through the spring, and stopping loses nothing', async () => {
  const { dir, ctx } = project();
  try {
    const before = text(dir);
    const r = (await registry.run('move_camera', { composition: 'film', camera: 'cam', follow: 'carrier', at: 0.5 }, ctx)) as Record<string, unknown>;
    assert.equal(r.follow, 'carrier');
    assert.equal(r.parked, true);
    assert.match(text(dir), /follow=\{ref\('carrier'\)\}/);
    assert.match(text(dir), /moga-parked follow place/);
    assert.equal(cam(dir).attrs.x, undefined);
    // at rest on the carrier, centred at life size; lagging behind as it moves; settled on it after it stops
    const read = async (at: number) => (await cuts(ctx, at)).follow.find((f) => f.camera === 'cam')!;
    const rest = await read(0.5);
    assert.deepEqual(rest.eye, [100, 180, 600]);
    assert.deepEqual(rest.offsetNow, [0, 0, 600]);
    const moving = await read(1.5);
    assert.ok(moving.point![0] > 100 && moving.point![0] < 300, JSON.stringify(moving));
    const settled = await read(3.9);
    assert.ok(Math.abs(settled.point![0] - 500) < 1, JSON.stringify(settled));
    // the spring, then an offset keyed where the offset is keyed
    await registry.run(
      'move_camera',
      { composition: 'film', camera: 'cam', follow: { on: 'carrier', bounce: 0.2, duration: 0.8, offset: [0, -40, 900] } },
      ctx,
    );
    assert.match(text(dir), /followSpring=\{\{bounce: 0\.2, duration: 0\.8\}\}/);
    assert.equal((await read(0.5)).eye[1], 140);
    // a pan moves the offset, as the frame shows it
    await registry.run('move_camera', { composition: 'film', camera: 'cam', pan: { x: 30, y: 0 }, at: 0.5 }, ctx);
    assert.deepEqual((await read(0.5)).offsetNow, [30, -40, 900]);
    // the rig answers its follow
    const rig = (await registry.run('camera_rig', { composition: 'film', camera: 'cam', at: 0.5 }, ctx)) as { follow: FollowRead; chain: unknown[] };
    assert.equal(rig.follow.on, 'carrier');
    assert.deepEqual(rig.follow.spring, { bounce: 0.2, duration: 0.8 });
    // stop: the keyed place comes back as written
    await registry.run('move_camera', { composition: 'film', camera: 'cam', follow: null, at: 2 }, ctx);
    assert.equal(text(dir), before);
  } finally {
    await ctx.renderer.close();
  }
});

test('stopping with nothing parked keeps the frame at the moment; refusals write nothing', async () => {
  const { dir, ctx } = project(SOURCE.replace(/<Camera[^>]*\/>/, '<Camera id="cam" lens={600} follow={ref("carrier")} />'));
  try {
    const before = text(dir);
    for (const follow of ['cam', 'nope', 'g/inner']) {
      await assert.rejects(registry.run('move_camera', { composition: 'film', camera: 'cam', follow }, ctx), (e: { code?: string }) => {
        assert.equal(e.code, 'camera/follow_target');
        return true;
      });
      assert.equal(text(dir), before);
    }
    // a layer of a group beside it may be followed
    await registry.run('move_camera', { composition: 'film', camera: 'cam', follow: 'inner' }, ctx);
    assert.match(text(dir), /follow=\{ref\('inner'\)\}/);
    // deleting the layer followed would leave the file not compiling: refused
    const kept = text(dir);
    await assert.rejects(registry.run('delete_elements', { composition: 'film', elements: ['g'] }, ctx), /not compile|unknown-ref|no element/);
    assert.equal(text(dir), kept);
    // renaming it renames what the camera follows
    await registry.run('edit_tsx', { path: FILE, edit: { edit: 'rename', element: 'g/inner', to: 'chip' } }, ctx);
    assert.match(text(dir), /follow=\{ref\('chip'\)\}/);
    await registry.run('move_camera', { composition: 'film', camera: 'cam', follow: 'carrier' }, ctx);
    const eye = (await cuts(ctx, 1.4)).follow[0]!.eye;
    await registry.run('move_camera', { composition: 'film', camera: 'cam', follow: null, at: 1.4 }, ctx);
    assert.equal(cam(dir).attrs.follow, undefined);
    assert.deepEqual((await cuts(ctx, 1.4)).cameras[0]!.world.eye, eye);
    // one write is one undo
    await registry.run('undo', {}, ctx);
    assert.match(text(dir), /follow=\{ref\('carrier'\)\}/);
  } finally {
    await ctx.renderer.close();
  }
});
