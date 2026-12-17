// Two Camera layers and a moving parent, the operations in formal/camera plus numeric edits.
// CAMERA_SEED=1641 CAMERA_STEPS=80 replays one run. Each shuffled deck visits every action.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createContext } from '../ops/context.ts';
import { registry } from '../ops/registry.ts';
import { parseTsx, printTsx } from '../ops/tsx-parse.ts';
import { tmpProject } from './helpers.ts';
import type { CameraPlan } from '../core/parent-space.ts';
import type { TimelineRows } from '../core/timeline-edit-rpc.ts';
import { orientationEdit } from '../studio/features/tsx-transform-3d.ts';
import { anglesOf } from '../core/parent-space.ts';

const actions = [
  'select',
  'seek',
  'nextCut',
  'previousCut',
  'manual',
  'path',
  'target',
  'conflict',
  'invalid',
  'hide',
  'front',
  'trim',
  'lens',
  'blur',
  'rotate',
  'motion',
  'parent',
  'studio',
  'inspect',
] as const;
const initial = `export default (<Composition id="film" width={640} height={360} fps={30} duration={3}>
  <Null id="rig" scaleZ={1.4} rotateY={18} x={[{at:0,value:0},{at:3,value:60}]}/>
  <Camera id="a" lens={600} position={[{at:0,value:[300,180,800]},{at:3,value:[320,180,600]}]}/>
  <Camera id="b" lens={700} position={[{at:0,value:[330,180,700]},{at:3,value:[300,180,500]}]} target={[320,180,0]} start={1} duration={1}/>
</Composition>);`;
const seeds = process.env.CAMERA_SEED ? [Number(process.env.CAMERA_SEED)] : [1641, 1746, 1642];

for (const seed of seeds)
  test('Camera edits, cuts and undo seed ' + seed, async () => {
    const dir = tmpProject();
    const file = 'compositions/film.tsx';
    const abs = path.join(dir, file);
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    fs.writeFileSync(abs, printTsx(parseTsx(initial)));
    const ctx = createContext(dir);
    const run = (name: string, input: Record<string, unknown>) => registry.run(name, input, ctx);
    let s = seed;
    const pick = (n: number) => Math.floor(((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 2 ** 32) * n);
    let selected = 'a',
      frame = 45;
    const other = () => (selected === 'a' ? 'b' : 'a');
    const read = async (element?: string) =>
      (await run('camera_rig', { composition: 'film', cuts: true, at: frame / 30, ...(element ? { camera: element } : {}) })) as CameraPlan;
    const edit = (props: Record<string, unknown>) => run('edit_elements', { composition: 'film', elements: [{ element: selected, props }] });
    const mode = (m: 'manual' | 'target' | 'path') => ({ orient: m === 'path' ? 'path' : null, target: m === 'target' ? [320, 180, 0] : null });
    const source = () => fs.readFileSync(abs, 'utf8');
    async function verify() {
      const plan = await read();
      const rows = ((await run('timeline_rows', { composition: 'film' })) as TimelineRows).rows;
      assert.equal(plan.cameras.length, 2);
      for (const cam of plan.cameras) {
        assert.deepEqual(rows.find((r) => r.id === cam.id)?.tsx?.filming, cam.effective);
        assert.ok(!cam.local.orient || !cam.local.target);
        assert.ok(Math.abs(Math.hypot(...cam.world.forward) - 1) < 1e-8);
      }
      const contains = (ranges: number[][], n: number) => ranges.some(([a, b]) => a! <= n && n < b!);
      for (let n = 0; n < 90; n++) {
        const expected = plan.cameras.filter((c) => !c.off && contains([c.span], n)).at(-1)?.id ?? null;
        assert.deepEqual(
          plan.cameras.filter((c) => contains(c.effective, n)).map((c) => c.id),
          expected ? [expected] : [],
        );
        assert.equal(contains(plan.gaps, n), !expected);
        if (n === frame) assert.equal(plan.active, expected);
      }
      const named = await read(selected);
      assert.equal(named.active, plan.active);
      assert.deepEqual(named.cameras, [plan.cameras.find((c) => c.id === selected)]);
      return plan;
    }
    const steps: string[] = [];
    const deck: (typeof actions)[number][] = [];
    try {
      for (let i = 0; i < Number(process.env.CAMERA_STEPS ?? actions.length * 2); i++) {
        if (!deck.length) deck.push(...actions);
        const action = deck.splice(pick(deck.length), 1)[0]!;
        steps.push(action + '(' + selected + '@' + frame + ')');
        const before = source();
        const prev = await read();
        const me = prev.cameras.find((c) => c.id === selected)!;
        const args = { composition: 'film', elements: [selected] };
        let expected: ReturnType<typeof mode> | undefined;
        switch (action) {
          case 'select':
            selected = other();
            break;
          case 'seek':
            frame = pick(90);
            break;
          case 'nextCut':
          case 'previousCut': {
            const cuts = prev.cameras
              .flatMap((c) => c.effective.flat())
              .filter((n) => n >= 0 && n < 90)
              .sort((a, b) => a - b);
            frame = (action === 'nextCut' ? cuts.find((n) => n > frame) : cuts.reverse().find((n) => n < frame)) ?? frame;
            break;
          }
          case 'manual':
          case 'target':
          case 'path':
            expected = mode(action);
            await edit(expected);
            break;
          case 'conflict':
            await assert.rejects(edit({ orient: 'path', target: [0, 0, 0] }), /remove target/i);
            assert.equal(source(), before);
            break;
          case 'invalid':
            await assert.rejects(edit({ orient: 'backwards', target: null }), /orient is path/);
            assert.equal(source(), before);
            break;
          case 'hide':
            await run('set_layers', { ...args, off: !me.off });
            break;
          case 'front':
            await run('edit_elements', { composition: 'film', elements: [{ element: selected, order: 'front' }] });
            break;
          case 'trim':
            await run('trim_elements', { ...args, edge: 'tail', to: me.span[1] === 59 ? '65f' : '59f' });
            break;
          case 'lens':
            await edit({ lens: 420 + pick(380) });
            break;
          case 'blur':
            await edit({ motionBlurOff: !me.local.motionBlurOff, shutter: 120 });
            break;
          case 'rotate':
            await edit({ rotateY: pick(61) - 30, rotateX: pick(25) - 12, roll: pick(12) });
            break;
          case 'motion':
            await edit({
              position: [
                { at: 0, value: [330, 160, 800] },
                { at: 2, value: [320 + pick(100), 180, 500] },
              ],
            });
            break;
          case 'parent':
            await run('set_parent', { composition: 'film', element: selected, parent: me.parent ? null : 'rig', keep: false });
            break;
          case 'studio': {
            expected = mode(me.local.orient ? 'target' : 'path');
            const sets = orientationEdit(
              selected,
              me.local.orient ? 'path' : me.local.target ? 'target' : 'manual',
              expected.orient ? 'path' : 'target',
              640,
              360,
            );
            await run('set_tsx_attrs', { path: file, sets });
            break;
          }
          case 'inspect':
            break;
        }
        const after = source();
        const plan = await verify();
        const cam = plan.cameras.find((c) => c.id === selected)!;
        if (expected) {
          assert.equal(cam.local.orient, expected.orient);
          assert.deepEqual(cam.local.target, expected.target);
          assert.deepEqual(
            plan.cameras.find((c) => c.id === other()),
            prev.cameras.find((c) => c.id === other()),
          );
        }
        if (cam.local.orient) {
          const rig = (await run('camera_rig', { composition: 'film', camera: selected, at: frame / 30 })) as { pose: { rotateY: number; rotateX: number } };
          const a = anglesOf(cam.world.forward);
          assert.equal(rig.pose.rotateY, a.yaw);
          assert.equal(rig.pose.rotateX, a.pitch);
        }
        if (before !== after) {
          await run('undo', {});
          assert.equal(source(), before);
          assert.deepEqual(await read(), prev);
          await run('redo', {});
          assert.equal(source(), after);
          assert.deepEqual(await read(), plan);
        }
      }
    } catch (error) {
      throw new Error('CAMERA_SEED=' + seed + ' ' + steps.join(' → '), { cause: error });
    } finally {
      await ctx.renderer.close();
    }
  });
