// Seeded, replayable runs of focus edits interleaved with reference changes and camera cuts (formal/camera-focus):
// follow, clear, a number, keys by hand, a renamed or deleted subject, a stale pick, a loop, reorder, trim, hide,
// seek and cut jumps, each through the registry. After every step the file compiles, focusOn and focusDistance are never
// both written, a keyed distance is written or parked, the read distance is the view-axis distance, an edit moves no
// camera and leaves the other camera's read alone, a refused edit leaves the text, and undo then redo give it back.
// FOCUS_SEED=2001 FOCUS_STEPS=200 node scripts/tests.ts fast test/tsx-camera-focus-monkey.test.ts replays one run.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { focusOf, parkedOf } from '../core/camera-focus.ts';
import { dot, sub, toWorld, type CameraPlan, type Place, type Vec } from '../core/parent-space.ts';
import { valueOf } from '../core/tsx-values.ts';
import { createContext } from '../ops/context.ts';
import { registry } from '../ops/registry.ts';
import { tsxProps } from '../ops/tsx-compile.ts';
import { parseTsx, printTsx } from '../ops/tsx-parse.ts';
import { tmpProject } from './helpers.ts';

const SOURCE = `export default (<Composition id="film" width={640} height={360} fps={30} duration={3}>
  <Null id="rig" x={[{at:0,value:300},{at:3,value:360}]} y={180} rotateY={[{at:0,value:0},{at:3,value:24}]} />
  <Rect id="kiko" parent="rig" x={20} y={0} z={[{at:0,value:-40},{at:3,value:90}]} w={60} h={60} fill="#ff957d" />
  <Rect id="card" x={420} y={160} z={150} w={80} h={120} fill="#9caeff" />
  <Camera id="a" lens={600} aperture={24} position={[300,170,820]} rotateY={-8} focusDistance={[{at:0,value:700},{at:2,value:900}]} />
  <Camera id="b" lens={800} aperture={30} x={340} y={180} z={760} target={[330,180,0]} start={1} duration={1} />
</Composition>);`;
const actions = [
  'select',
  'seek',
  'nextCut',
  'follow',
  'stale',
  'loop',
  'clear',
  'number',
  'key',
  'rename',
  'delete',
  'front',
  'trim',
  'hide',
  'inspect',
] as const;
const seeds = process.env.FOCUS_SEED ? [Number(process.env.FOCUS_SEED)] : [2001, 1637, 1986];
const FILE = 'compositions/film.tsx';
type Read = CameraPlan & { focus: { camera: string; on: string | null; px: number; filming: boolean; parked: string | null }[] };

for (const seed of seeds)
  test('Camera focus edits, references and cuts, seed ' + seed, async () => {
    const dir = tmpProject();
    const abs = path.join(dir, FILE);
    fs.writeFileSync(abs, printTsx(parseTsx(SOURCE)));
    const ctx = createContext(dir);
    const run = (name: string, input: Record<string, unknown>) => registry.run(name, input, ctx);
    let s = seed;
    const pick = (n: number) => Math.floor(((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 2 ** 32) * n);
    let selected: 'a' | 'b' = 'a';
    let frame = 40;
    let subject = 'kiko';
    // what the Studio last read: a pick from it may name a layer that is gone since
    let seen = ['kiko', 'card', 'rig'];
    const source = () => fs.readFileSync(abs, 'utf8');
    const tree = () => parseTsx(source()).root[0]!.children;
    const read = async (camera?: string) =>
      (await run('camera_rig', { composition: 'film', cuts: true, at: frame / 30, ...(camera ? { camera } : {}) })) as Read;
    const focus = (to: unknown, camera = selected) => run('move_camera', { composition: 'film', camera, focus: to, at: frame / 30 });
    const num = async (id: string, t: number) => {
      const props = await tsxProps(dir, FILE, id, t);
      assert.ok(Array.isArray(props), JSON.stringify(props));
      return (n: string, d: number) => {
        const v = props.find((p) => p.name === n)?.value;
        return typeof v === 'number' ? v : d;
      };
    };
    const place = async (id: string, t: number): Promise<Vec> => {
      const el = tree().find((e) => e.id === id)!;
      const me = await num(id, t);
      const chain: Place[] = [];
      if (el.attrs.parent !== undefined) {
        const p = await num('rig', t);
        chain.push({ x: p('x', 0), y: p('y', 0), z: p('z', 0), rotate: 0, scale: 1, rotateX: 0, rotateY: p('rotateY', 0), scaleZ: 1 });
      }
      return toWorld(chain, [me('x', 0), me('y', 0), me('z', 0)]);
    };
    async function verify(): Promise<Read> {
      const plan = await read();
      for (const el of tree().filter((e) => e.tag === 'Camera')) {
        const f = focusOf(el);
        assert.ok(f.on === null || el.attrs.focusDistance === undefined, 'focusOn and focusDistance together on ' + el.id);
        // a's keyed distance is never lost: written, or parked while it follows
        if (el.id === 'a') {
          const src = f.on === null ? el.attrs.focusDistance : parkedOf(el);
          assert.equal(src && valueOf(src).kind, 'keys', 'keys of a lost: ' + src);
        }
        const c = plan.cameras.find((x) => x.id === el.id)!;
        const r = plan.focus.find((x) => x.camera === el.id)!;
        assert.equal(r.on, f.on);
        assert.equal(r.filming, plan.active === el.id);
        if (f.on && !f.on.match(/^[ab]$/)) {
          const want = dot(sub(await place(f.on, frame / 30), c.world.eye), c.world.forward);
          assert.ok(Math.abs(r.px - want) < 1e-3, `${el.id} follows ${f.on} at ${frame}: ${r.px} vs ${want}`);
        }
      }
      return plan;
    }
    const steps: string[] = [];
    const deck: (typeof actions)[number][] = [];
    try {
      for (let i = 0; i < Number(process.env.FOCUS_STEPS ?? actions.length * 3); i++) {
        if (!deck.length) deck.push(...actions);
        const action = deck.splice(pick(deck.length), 1)[0]!;
        steps.push(`${action}(${selected}@${frame})`);
        const before = source();
        const prev = await verify();
        const other: 'a' | 'b' = selected === 'a' ? 'b' : 'a';
        let focused = false;
        switch (action) {
          case 'select':
            selected = other;
            break;
          case 'seek':
            frame = pick(90);
            break;
          case 'nextCut': {
            const cuts = prev.cameras.flatMap((c) => c.effective.flat()).filter((n) => n > frame && n < 90);
            frame = cuts.length ? Math.min(...cuts) : 0;
            break;
          }
          case 'follow':
            await focus([subject, 'card'][pick(2)]);
            focused = true;
            break;
          case 'stale': {
            // a pick from the last read: refused when it is gone, taken when it is still there
            const name = seen[pick(seen.length)]!;
            const there = tree().find((e) => e.id === name);
            const loops = there?.tag === 'Camera' && focusOf(there).on === selected;
            if (there && name !== selected && !loops) {
              await focus(name);
              focused = true;
            } else {
              await assert.rejects(focus(name), (e: Error & { code?: string }) => e.code === 'camera/focus_target');
              assert.equal(source(), before);
            }
            break;
          }
          case 'loop':
            if (focusOf(tree().find((e) => e.id === other)!).on === selected)
              await assert.rejects(focus(other), (e: Error) => /measure-cycle/.test(e.message) && /focus: null/.test(e.message));
            else if (focusOf(tree().find((e) => e.id === selected)!).on !== other) {
              await focus(other);
              focused = true;
            }
            break;
          case 'clear':
            await focus(null);
            focused = true;
            break;
          case 'number':
            await focus(500 + pick(600));
            focused = true;
            break;
          case 'key': {
            const el = tree().find((e) => e.id === selected)!;
            if (focusOf(el).on === null)
              await run('edit_elements', {
                composition: 'film',
                elements: [
                  {
                    element: selected,
                    props: {
                      focusDistance: [
                        { at: 0, value: 650 },
                        { at: 1, value: 800 + pick(200) },
                      ],
                    },
                  },
                ],
              });
            break;
          }
          case 'rename': {
            const to = subject === 'kiko' ? 'hero' : 'kiko';
            await run('edit_tsx', { path: FILE, edit: { edit: 'rename', element: subject, to } });
            subject = to;
            break;
          }
          case 'delete': {
            const followed = tree().some((e) => e.tag === 'Camera' && focusOf(e).on === 'card');
            if (followed) {
              await assert.rejects(run('delete_elements', { composition: 'film', elements: ['card'] }));
              assert.equal(source(), before);
            }
            break;
          }
          case 'front':
            await run('edit_elements', { composition: 'film', elements: [{ element: selected, order: 'front' }] });
            break;
          case 'trim': {
            const me = prev.cameras.find((c) => c.id === selected)!;
            await run('trim_elements', { composition: 'film', elements: [selected], edge: 'tail', to: me.span[1] === 59 ? '65f' : '59f' });
            break;
          }
          case 'hide': {
            const me = prev.cameras.find((c) => c.id === selected)!;
            await run('set_layers', { composition: 'film', elements: [selected], off: !me.off });
            break;
          }
          case 'inspect':
            seen = tree().map((e) => e.id);
            break;
        }
        const after = source();
        const plan = await verify();
        if (focused) {
          // a focus edit moves no camera, and leaves the other camera's read and which camera films as they were
          assert.equal(plan.active, prev.active);
          for (const c of plan.cameras) {
            const was = prev.cameras.find((x) => x.id === c.id)!;
            assert.deepEqual(c.world, was.world);
            if (c.id !== selected) {
              assert.deepEqual(c, was);
              assert.deepEqual(
                plan.focus.find((f) => f.camera === c.id),
                prev.focus.find((f) => f.camera === c.id),
              );
            }
          }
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
      throw new Error('FOCUS_SEED=' + seed + ' ' + steps.join(' → '), { cause: error });
    } finally {
      await ctx.renderer.close();
    }
  });
