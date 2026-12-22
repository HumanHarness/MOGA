// Seeded, replayable runs of follow edits interleaved with the edits around them (formal/camera-follow): follow a layer
// (one in a group too), a spring, an offset, stop, the place keyed by hand, a pan of a following camera, a parent set, a
// renamed or deleted layer, a stale pick, a loop, undo, redo and seeks, each through the registry. After every step the
// file compiles, a following camera has no parent or orient and its place is the offset written for it, a keyed place
// is written or parked, the eye the engine reads is the spring's point plus that offset, the other camera is left as it
// was, a refused edit leaves the text, and the frames read in a scrambled order are the frames read in order.
// FOLLOW_SEED=627 FOLLOW_STEPS=200 node scripts/tests.ts fast test/camera-follow-monkey.test.ts replays one run.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { followOf, parkedOf } from '../core/camera-follow.ts';
import type { CameraPlan } from '../core/parent-space.ts';
import type { TsxEl } from '../core/tsx-tree.ts';
import { valueOf } from '../core/tsx-values.ts';
import { createContext } from '../ops/context.ts';
import { registry } from '../ops/registry.ts';
import { parseTsx, printTsx } from '../ops/tsx-parse.ts';
import type { FollowRead } from '../ops/registry/tsx-camera-follow.ts';
import { tmpProject } from './helpers.ts';

const SOURCE = `export default (<Composition id="film" width={640} height={360} fps={30} duration={3}>
  <Rect id="carrier" x={[{at:0,value:120},{at:0.6,value:120},{at:1.6,value:520,ease:"inOut"},{at:2.4,value:300}]} y={(t) => 180 + 40 * sin(t * 4)} z={[{at:0,value:0},{at:3,value:-200}]} w={40} h={40} fill="#ff957d" />
  <Group id="g"><Rect id="chip" x={[{at:0,value:400},{at:3,value:200}]} y={100} w={20} h={20} fill="#9caeff" /></Group>
  <Rect id="deep" x={(t) => depthOf("card") * 0.1} y={300} w={20} h={20} fill="#9caeff" />
  <Rect id="card" x={420} y={160} z={150} w={80} h={120} fill="#9caeff" />
  <Null id="rig" x={320} y={180} />
  <Camera id="a" lens={600} x={[{at:0,value:320},{at:3,value:360}]} y={180} z={600} />
  <Camera id="b" lens={800} x={300} y={170} z={800} start={1} duration={1} />
</Composition>);`;
const actions = ['select', 'seek', 'follow', 'stale', 'loop', 'spring', 'offset', 'stop', 'key', 'pan', 'parent', 'rename', 'delete', 'undo', 'scrub'] as const;
const seeds = process.env.FOLLOW_SEED ? [Number(process.env.FOLLOW_SEED)] : [627, 1637, 2001];
const FILE = 'compositions/film.tsx';
type Read = CameraPlan & { follow: FollowRead[] };

for (const seed of seeds)
  test('Camera follow edits, references and seeks, seed ' + seed, async () => {
    const dir = tmpProject();
    const abs = path.join(dir, FILE);
    fs.writeFileSync(abs, printTsx(parseTsx(SOURCE)));
    const ctx = createContext(dir);
    const run = (name: string, input: Record<string, unknown>) => registry.run(name, input, ctx);
    let s = seed;
    const pick = (n: number) => Math.floor(((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 2 ** 32) * n);
    let selected: 'a' | 'b' = 'a';
    let frame = 20;
    // the layers the Studio last read: a pick from it may name one gone since
    let seen = ['carrier', 'chip', 'card'];
    const names = { carrier: 'carrier', chip: 'chip' };
    const source = () => fs.readFileSync(abs, 'utf8');
    const tree = () => parseTsx(source()).root[0]!.children;
    const camera = (id: string) => tree().find((e) => e.id === id)!;
    const read = async (f = frame) => (await run('camera_rig', { composition: 'film', cuts: true, at: f / 30 })) as Read;
    const follow = (to: unknown, cam = selected) => run('move_camera', { composition: 'film', camera: cam, follow: to, at: frame / 30 });
    async function verify(): Promise<Read> {
      const plan = await read();
      for (const el of tree().filter((e) => e.tag === 'Camera')) {
        const f = followOf(el);
        if (f.on) {
          assert.equal(el.attrs.parent, undefined, 'a following camera with a parent: ' + el.id);
          assert.equal(el.attrs.orient, undefined);
        }
        // a's keyed place is never lost: written, or parked while it follows
        if (el.id === 'a') {
          const src = f.on === null ? el.attrs.x : parkedOf(el)?.x;
          assert.equal(src && valueOf(src).kind, 'keys', 'keys of a lost: ' + src);
        }
        const c = plan.cameras.find((x) => x.id === el.id)!;
        const r = plan.follow.find((x) => x.camera === el.id)!;
        assert.equal(r.on, f.on);
        r.eye.forEach((v, k) => assert.ok(Math.abs(v - c.world.eye[k]!) < 1e-3));
        if (f.on) r.point!.forEach((v, k) => assert.ok(Math.abs(v + r.offsetNow[k]! - r.eye[k]!) < 1e-3));
      }
      return plan;
    }
    const steps: string[] = [];
    const deck: (typeof actions)[number][] = [];
    try {
      for (let i = 0; i < Number(process.env.FOLLOW_STEPS ?? actions.length * 3); i++) {
        if (!deck.length) deck.push(...actions);
        const action = deck.splice(pick(deck.length), 1)[0]!;
        steps.push(`${action}(${selected}@${frame})`);
        const before = source();
        const prev = await verify();
        const other: 'a' | 'b' = selected === 'a' ? 'b' : 'a';
        const following = followOf(camera(selected)).on;
        let refused = false;
        const expectRefused = async (p: Promise<unknown>, why: RegExp) => {
          await assert.rejects(p, why);
          assert.equal(source(), before, 'a refused edit changed the file');
          refused = true;
        };
        switch (action) {
          case 'select':
            selected = other;
            break;
          case 'seek':
            frame = pick(90);
            break;
          case 'follow': {
            const to = [names.carrier, names.chip][pick(2)]!;
            if (camera(selected).attrs.parent !== undefined) await expectRefused(follow(to), /parent/);
            else await follow(to);
            seen = [names.carrier, names.chip, 'card'];
            break;
          }
          case 'stale': {
            const gone = seen.find((id) => !tree().some((e) => e.id === id) && !tree().some((e) => e.children.some((c) => c.id === id)));
            if (gone) await expectRefused(follow(gone), /beside|follow/);
            break;
          }
          case 'loop':
            if (camera(selected).attrs.parent === undefined) await expectRefused(follow('deep'), /measure-cycle|round|follow/);
            break;
          case 'spring':
            if (following) await follow({ on: following, bounce: [0, 0.2, 0.5][pick(3)], duration: [0.3, 0.6, 1.2][pick(3)] });
            break;
          case 'offset':
            if (following) await follow({ on: following, offset: [pick(80) - 40, pick(80) - 40, 400 + pick(400)] });
            break;
          case 'stop':
            if (following) {
              const eye = prev.cameras.find((c) => c.id === selected)!.world.eye;
              await follow(null);
              // with nothing parked, the frame at the moment stays
              if (!parkedOf(camera(selected)) && !before.includes('moga-parked'))
                (await read()).cameras
                  .find((c) => c.id === selected)!
                  .world.eye.forEach((v, k) => assert.ok(Math.abs(v - eye[k]!) < 1e-3, `stopped ${selected} moved: ${eye} to ${v} at ${k}`));
            }
            break;
          case 'key':
            if (!following)
              await run('set_tsx_attrs', {
                path: FILE,
                sets: [{ element: selected, attr: 'y', value: `{[{at:0,value:${150 + pick(60)}},{at:2,value:200}]}` }],
              });
            break;
          case 'pan':
            if (camera(selected).attrs.position === undefined)
              await run('move_camera', { composition: 'film', camera: selected, pan: { x: pick(40) - 20, y: 0 }, at: frame / 30 });
            break;
          case 'parent':
            if (following) await expectRefused(run('set_parent', { composition: 'film', element: selected, parent: 'rig', keep: false }), /compile|follow/);
            break;
          case 'rename': {
            const which = pick(2) ? 'carrier' : 'chip';
            const to = names[which] === which ? which + '2' : which;
            await run('edit_tsx', { path: FILE, edit: { edit: 'rename', element: names[which], to } });
            names[which] = to;
            break;
          }
          case 'delete': {
            const followed = new Set(tree().flatMap((e) => (e.tag === 'Camera' && followOf(e).on ? [followOf(e).on!] : [])));
            if (followed.has(names.carrier))
              await expectRefused(run('delete_elements', { composition: 'film', elements: [names.carrier] }), /compile|unknown-ref|no element/);
            break;
          }
          case 'undo': {
            const undone = await run('undo', {}).then(
              () => true,
              (e: Error) => (/nothing to undo/.test(e.message) ? false : Promise.reject(e)),
            );
            if (undone) await run('redo', {});
            assert.equal(source(), before, 'undo then redo did not give the file back');
            break;
          }
          case 'scrub': {
            // frames read in a scrambled order are the frames read in order (nothing kept between frames)
            const frames = [0, 15, 31, 47, 60, 75, 89];
            const inOrder = [];
            for (const f of frames) inOrder.push((await read(f)).cameras.map((c) => c.world.eye));
            for (const k of [6, 2, 4, 0, 5, 1, 3])
              assert.deepEqual(
                (await read(frames[k]!)).cameras.map((c) => c.world.eye),
                inOrder[k],
                'scrubbed frame ' + frames[k],
              );
            break;
          }
        }
        const after = await verify();
        // an edit of the camera picked leaves the other as it was (a rename may rename what it follows)
        if (!refused && !['rename', 'undo'].includes(action)) {
          const was: TsxEl = parseTsx(before).root[0]!.children.find((e) => e.id === other)!;
          const now = camera(other);
          assert.deepEqual(now.attrs, was.attrs, `${action} changed ${other}`);
          const eye = (p: Read): number[] => p.cameras.find((c) => c.id === other)!.world.eye;
          if (action !== 'seek' && action !== 'scrub') assert.deepEqual(eye(after), eye(prev), `${action} moved ${other}`);
        }
      }
    } catch (e) {
      throw new Error(`seed ${seed} after ${steps.join(' ')}: ${(e as Error).message}`, { cause: e });
    } finally {
      await ctx.renderer.close();
    }
  });
