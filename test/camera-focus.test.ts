// A Camera's focus target (issue 2001): the switch between a followed layer and a distance (core/camera-focus.ts), what
// camera_rig reads and move_camera { focus } writes (ops/registry/tsx-camera-focus.ts), checked against the engine's
// own view-axis distance with a turned camera and a moving subject that follows a moving parent, at a cut, an overlap
// and a gap; a deleted, renamed or unknown target and a loop are refused and leave the file as it was.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { focusOf, focusPlan, parkedOf, withParked } from '../core/camera-focus.ts';
import { dot, sub, toWorld, type Place, type Vec } from '../core/parent-space.ts';
import type { CameraPlan } from '../core/parent-space.ts';
import type { TsxEl } from '../core/tsx-tree.ts';
import { createContext } from '../ops/context.ts';
import { registry } from '../ops/registry.ts';
import { tsxProps } from '../ops/tsx-compile.ts';
import { parseTsx, printTsx } from '../ops/tsx-parse.ts';
import { tmpProject } from './helpers.ts';

const cam = (attrs: Record<string, string>, lead?: string[]): TsxEl => ({ id: 'cam', tag: 'Camera', attrs, children: [], ...(lead ? { lead } : {}) });

test('the switch parks a keyed or worked-out distance and brings it back as written', () => {
  const keys = '{[{at:0,value:600},{at:2,value:800}]}';
  const follow = focusPlan(cam({ focusDistance: keys }), 'kiko', ['kiko'], null);
  assert.ok(!('why' in follow));
  assert.deepEqual(follow.attrs, { focusOn: '{ref("kiko")}', focusDistance: null });
  const parked = withParked(['a note'], follow.parked);
  const on = cam({ focusOn: '{ref("kiko")}' }, parked);
  assert.equal(parkedOf(on), keys);
  assert.deepEqual(focusOf(on), { on: 'kiko', distance: 'lens', parked: 'keys' });
  // following another keeps what is parked; clearing brings it back and drops the line, the other comment stays
  const other = focusPlan(on, 'twin', ['kiko', 'twin'], null);
  assert.ok(!('why' in other) && other.parked === keys);
  const back = focusPlan(on, null, ['kiko'], 1234);
  assert.ok(!('why' in back));
  assert.deepEqual(back.attrs, { focusOn: null, focusDistance: keys });
  assert.deepEqual(withParked(parked, back.parked), ['a note']);
  // nothing parked: the distance it resolves to now is kept
  const kept = focusPlan(cam({ focusOn: '{ref("kiko")}' }), null, ['kiko'], 912.123456);
  assert.ok(!('why' in kept));
  assert.equal(kept.attrs.focusDistance, '{912.1235}');
  // an expression stays the file's; a comment never holds its own end
  const expr = '{(t) => 500 + t * 10 /* */}';
  assert.match((focusPlan(cam({ focusOn: '{ref("kiko")}' }, withParked(undefined, expr)), 700, ['kiko'], null) as { why: string }).why, /worked out/);
  assert.ok(!withParked(undefined, expr)![0]!.includes('*/'));
  assert.equal(parkedOf(cam({}, withParked(undefined, expr))), expr);
  assert.equal((focusPlan(cam({}), 'cam', ['kiko'], null) as { code: string }).code, 'camera/focus_target');
  assert.match((focusPlan(cam({}), 'gone', ['kiko'], null) as { why: string }).why, /kiko/);
  assert.equal((focusPlan(cam({ focusOn: '{ref("kiko")}' }), 'kiko', ['kiko'], null) as { changed: boolean }).changed, false);
});

const SOURCE = `export default (<Composition id="film" width={640} height={360} fps={30} duration={4}>
  <Null id="rig" x={[{at:0,value:300},{at:4,value:360}]} y={180} z={[{at:0,value:0},{at:4,value:-120}]} rotateY={[{at:0,value:0},{at:4,value:30}]} />
  <Rect id="kiko" parent="rig" x={20} y={0} z={[{at:0,value:-40},{at:4,value:80}]} w={60} h={60} fill="#ff957d" />
  <Rect id="card" x={420} y={160} z={150} w={80} h={120} fill="#9caeff" />
  <Group id="shelf"><Rect id="cup" x={200} y={260} z={-200} w={40} h={40} fill="#6ee1d7" /></Group>
  <Camera id="a" lens={600} aperture={24} position={[300,170,820]} rotateY={-8} duration={2.5} focusDistance={[{at:0,value:700},{at:2,value:900}]} />
  <Camera id="b" lens={800} aperture={30} x={340} y={180} z={760} target={[330,180,0]} start={1} duration={1} />
</Composition>);`;

function project() {
  const dir = tmpProject();
  const abs = path.join(dir, 'compositions/film.tsx');
  fs.writeFileSync(abs, printTsx(parseTsx(SOURCE)));
  const ctx = createContext(dir);
  const run = (name: string, input: Record<string, unknown>) => registry.run(name, input, ctx);
  return { dir, ctx, run, source: () => fs.readFileSync(abs, 'utf8') };
}

/** Where `id` is in the world at t: its place through its parents, worked out from the engine's own values. */
async function worldOf(dir: string, id: string, t: number, parent?: string): Promise<Vec> {
  const num = async (el: string) => {
    const props = await tsxProps(dir, 'compositions/film.tsx', el, t);
    assert.ok(Array.isArray(props));
    return (n: string, d: number) => {
      const v = props.find((p) => p.name === n)?.value;
      return typeof v === 'number' ? v : d;
    };
  };
  const me = await num(id);
  const chain: Place[] = [];
  if (parent) {
    const p = await num(parent);
    chain.push({
      x: p('x', 0),
      y: p('y', 0),
      z: p('z', 0),
      rotate: p('rotate', 0),
      scale: p('scale', 1),
      rotateX: p('rotateX', 0),
      rotateY: p('rotateY', 0),
      scaleZ: p('scaleZ', 1),
    });
  }
  return toWorld(chain, [me('x', 0), me('y', 0), me('z', 0)]);
}

test('the focus read matches the engine’s view-axis distance at a cut, an overlap and a gap', async () => {
  const { dir, ctx, run, source } = project();
  try {
    const at = (frame: number, camera?: string) =>
      run('camera_rig', { composition: 'film', cuts: true, at: frame / 30, ...(camera ? { camera } : {}) }) as Promise<
        CameraPlan & { focus: { camera: string; on: string | null; px: number; filming: boolean; notes: string[]; parked: string | null }[] }
      >;
    // b follows the subject while a still films and while b films over it; a follows the cup in a group
    const written = (await run('move_camera', { composition: 'film', camera: 'b', focus: 'kiko' })) as Record<string, unknown>;
    assert.deepEqual(written, { camera: 'b', focus: 'kiko', distance: 'lens', parked: null, changed: true });
    await run('move_camera', { composition: 'film', camera: 'a', focus: 'cup', at: 0.5 });
    for (const frame of [15, 30, 45, 74, 75, 90, 119]) {
      const plan = await at(frame);
      assert.equal(plan.active, frame < 30 ? 'a' : frame < 60 ? 'b' : frame < 75 ? 'a' : null);
      if (frame >= 75) assert.ok(plan.gaps.some(([s, e]) => s <= frame && frame < e));
      for (const c of plan.cameras) {
        const subject = c.id === 'b' ? await worldOf(dir, 'kiko', frame / 30, 'rig') : await worldOf(dir, 'cup', frame / 30);
        const expected = dot(sub(subject, c.world.eye), c.world.forward);
        const read = plan.focus.find((f) => f.camera === c.id)!;
        assert.ok(Math.abs(read.px - expected) < 1e-3, `${c.id}@${frame}: ${read.px} vs ${expected}`);
        assert.equal(read.filming, plan.active === c.id);
        assert.equal(
          read.notes.some((n) => n.includes('films this frame') || n.includes('no camera films')),
          !read.filming,
        );
      }
      // one camera read alone, even while the other films, says the same
      assert.deepEqual(
        (await at(frame, 'b')).focus,
        plan.focus.filter((f) => f.camera === 'b'),
      );
    }
    assert.equal((await at(15)).focus.find((f) => f.camera === 'a')!.parked, 'keys');
    // the pose read reads it too
    const rig = (await run('camera_rig', { composition: 'film', camera: 'a', at: 0.5 })) as { focus: { on: string } };
    assert.equal(rig.focus.on, 'cup');
    // aperture 0: the read says focus shows nothing
    await run('edit_elements', { composition: 'film', elements: [{ element: 'b', props: { aperture: 0 } }] });
    assert.ok((await at(45)).focus.find((f) => f.camera === 'b')!.notes.some((n) => n.startsWith('aperture is 0')));
    assert.match(source(), /moga-parked focusDistance/);
  } finally {
    await ctx.renderer.close();
  }
});

test('editing an inactive camera’s focus moves no camera and leaves the shot as it was', async () => {
  const { ctx, run } = project();
  try {
    const read = async (frame: number) =>
      (await run('camera_rig', { composition: 'film', cuts: true, at: frame / 30 })) as CameraPlan & { focus: { camera: string }[] };
    for (const [camera, frame] of [
      ['b', 15],
      ['a', 45],
      ['b', 100],
    ] as const) {
      const before = await read(frame);
      await run('move_camera', { composition: 'film', camera, focus: 'card', at: frame / 30 });
      const after = await read(frame);
      assert.equal(after.active, before.active);
      for (const c of after.cameras) {
        const was = before.cameras.find((x) => x.id === c.id)!;
        // nothing moves: eye, view, roll, lens and every other camera's whole read
        assert.deepEqual(c.world, was.world);
        assert.deepEqual({ ...c.local, focusDistance: 0 }, { ...was.local, focusDistance: 0 });
        if (c.id !== camera) {
          assert.deepEqual(c, was);
          assert.deepEqual(
            after.focus.find((f) => f.camera === c.id),
            before.focus.find((f) => f.camera === c.id),
          );
        }
      }
      await run('undo', {});
      assert.deepEqual(await read(frame), before);
    }
  } finally {
    await ctx.renderer.close();
  }
});

test('a deleted, renamed, unknown or looping target is refused or followed, and a refusal leaves the file as it was', async () => {
  const { run, ctx, source } = project();
  try {
    await run('move_camera', { composition: 'film', camera: 'b', focus: 'kiko' });
    // renamed: the camera follows it under its new name
    await run('edit_tsx', { path: 'compositions/film.tsx', edit: { edit: 'rename', element: 'kiko', to: 'hero' } });
    assert.match(source(), /focusOn=\{ref\(['"]hero['"]\)\}/);
    // renamed inside a group: found there too
    await run('move_camera', { composition: 'film', camera: 'a', focus: 'cup' });
    await run('edit_tsx', { path: 'compositions/film.tsx', edit: { edit: 'rename', element: 'cup', to: 'mug' } });
    assert.match(source(), /id="a"[^>]*focusOn=\{ref\(['"]mug['"]\)\}/);
    // deleted: refused, nothing written
    let before = source();
    await assert.rejects(run('delete_elements', { composition: 'film', elements: ['hero'] }), /not compile|unknown-ref|no element/);
    assert.equal(source(), before);
    // unknown and self
    await assert.rejects(
      run('move_camera', { composition: 'film', camera: 'b', focus: 'nope' }),
      (e: Error & { code?: string }) => e.code === 'camera/focus_target' && /card/.test(e.message),
    );
    await assert.rejects(run('move_camera', { composition: 'film', camera: 'b', focus: 'b' }), /itself/);
    assert.equal(source(), before);
    // a loop: b follows a while a follows b
    await run('move_camera', { composition: 'film', camera: 'a', focus: 'b' });
    before = source();
    await assert.rejects(
      run('move_camera', { composition: 'film', camera: 'b', focus: 'a' }),
      (e: Error & { code?: string }) => e.code === 'camera/focus_target' && /measure-cycle/.test(e.message) && /focus: null/.test(e.message),
    );
    assert.equal(source(), before);
    // a hand-written unknown target: the read says what to do
    fs.writeFileSync(path.join(ctx.project.dir, 'compositions/film.tsx'), before.replace(/ref\(['"]hero['"]\)/, 'ref("gone")'));
    await assert.rejects(
      run('camera_rig', { composition: 'film', cuts: true, at: 0 }),
      (e: Error & { code?: string }) => e.code === 'camera/focus_target' && /unknown-ref/.test(e.message) && /focus: null/.test(e.message),
    );
    // and the fix goes through though the file did not compile before it
    await run('move_camera', { composition: 'film', camera: 'b', focus: null, at: 1.5 });
    assert.doesNotMatch(source(), /gone/);
    assert.ok(((await run('camera_rig', { composition: 'film', cuts: true, at: 0 })) as CameraPlan).cameras.length === 2);
  } finally {
    await ctx.renderer.close();
  }
});

test('a number keys a keyed distance at the moment, and a distance written as an expression is refused', async () => {
  const { run, ctx, source } = project();
  try {
    await run('move_camera', { composition: 'film', camera: 'a', focus: 750, at: 1 });
    assert.match(source(), /\{at: 1, value: 750\}/);
    await run('set_tsx_attr', { path: 'compositions/film.tsx', element: 'b', attr: 'focusDistance', value: '{(t) => 600 + t * 100}' });
    const before = source();
    await assert.rejects(
      run('move_camera', { composition: 'film', camera: 'b', focus: 700, at: 1.5 }),
      (e: Error & { code?: string }) => e.code === 'camera/focus_written',
    );
    assert.equal(source(), before);
    // following then clearing keeps the expression whole
    await run('move_camera', { composition: 'film', camera: 'b', focus: 'card' });
    assert.match(source(), /moga-parked focusDistance/);
    await run('move_camera', { composition: 'film', camera: 'b', focus: null });
    assert.equal(source(), before);
  } finally {
    await ctx.renderer.close();
  }
});
