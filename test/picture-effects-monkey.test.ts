// A video and an image with effects of their picture (issue 2660), edited at random through the registry: effects and
// presets added, moved, keyframed and taken away, sound effects beside them, the layer renamed, all undone. The file
// always holds the model's chain, the source, time and sound of the clip are never touched, and the last effect gone
// leaves the element as it was first written. formal/picture-effects models the same.
// Replay with SEED=2660 STEPS=60 node --import ./test/home.ts --test test/picture-effects-monkey.test.ts
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { EFFECT_PRESETS, presetFits } from '../core/effect-presets.ts';
import { broken } from '../core/node-edits.ts';
import type { TsxEl } from '../core/tsx-tree.ts';
import { createContext } from '../ops/context.ts';
import { registry } from '../ops/registry.ts';
import { compileTsx } from '../ops/tsx-compile.ts';
import { parseTsx } from '../ops/tsx-parse.ts';
import { tmpProject } from './helpers.ts';
import { seeded } from './large-project.ts';

const seed = Number(process.env.SEED ?? 2660);
const steps = Number(process.env.STEPS ?? 60);
const rel = 'compositions/film.tsx';
const film = (clip: string) => `export default (<Composition id="film" width={640} height={360} fps={30} duration={6}>
  ${clip}
</Composition>);`;
const CLIPS = {
  Video: `<Video id="clip" src="/media/a.mp4" w={640} h={360} start={0.5} duration={4} offset={1} speed={1.5} volume={0.5} x={[{at:0,value:0},{at:1,value:40}]} />`,
  Image: `<Image id="clip" src="/media/a.png" w={640} h={360} start={0.5} duration={4} rotate={8} />`,
};
type Fx = { id: string; tag: string; attrs: Record<string, string> };
type Model = { id: string; sounds: string[]; effects: Fx[] };
type Action = 'add' | 'preset' | 'move' | 'remove' | 'key' | 'sound' | 'quiet' | 'rename' | 'undo';

for (const [tag, clip] of Object.entries(CLIPS))
  test(`effects of a <${tag}> through the registry, seed ${seed}`, async (t) => {
    const dir = tmpProject();
    const file = path.join(dir, rel);
    fs.writeFileSync(file, film(clip));
    fs.mkdirSync(path.join(dir, 'presets'), { recursive: true });
    fs.writeFileSync(
      path.join(dir, 'presets/soft.layer.tsx'),
      `export default (<Layer id="soft" takes={{ in: "Pixel" }}>
  <Blur id="soften" in={ref("in")} radius={4} />
  <Glow id="shine" in={ref("soften")} radius={12} opacity={0.5} />
  <Output id="out" in={ref("shine")} />
</Layer>);`,
    );
    const ctx = createContext(dir);
    const run = <T = unknown>(op: string, input: Record<string, unknown>) => registry.run(op, input, ctx) as Promise<T>;
    const read = () => fs.readFileSync(file, 'utf8');
    const element = () => parseTsx(read()).root[0]!.children[0]!;
    const first = element();
    const random = seeded(seed);
    const pick = <T>(of: readonly T[]) => of[Math.floor(random() * of.length)]!;
    const trace: string[] = [];
    const seen = new Set<Action>();
    const history: { model: Model; bytes: string }[] = [];
    let model: Model = { id: 'clip', sounds: [], effects: [] };
    const write = (edit: object) => run('write_tsx_nodes', { path: rel, layer: model.id, edit });
    try {
      for (let i = 0; i < steps; i++) {
        const before = read();
        const { effects, sounds } = model;
        const can: Action[] = ['rename'];
        if (effects.length < 5) can.push('add', 'preset');
        if (effects.length) can.push('remove', 'remove', 'key');
        if (effects.length > 1) can.push('move', 'move');
        if (tag === 'Video' && sounds.length < 3) can.push('sound');
        if (sounds.length) can.push('quiet');
        if (history.length) can.push('undo');
        const action = pick(can);
        trace.push(action);
        seen.add(action);
        const prior = model;
        switch (action) {
          case 'add': {
            const p = pick(EFFECT_PRESETS);
            assert.ok(presetFits(element(), p).ok);
            const node = { id: `fx${i}`, tag: p.tag, attrs: p.attrs };
            await write({ edit: 'add', node });
            model = { ...model, effects: [...effects, node] };
            break;
          }
          case 'preset': {
            const listed = await run<{ presets: { ports: unknown; fits: { fits: boolean; ports: { in: { candidates: string[] } } } }[] }>('list_presets', {
              path: rel,
              layer: model.id,
            });
            assert.deepEqual(listed.presets[0]!.ports, { in: 'Pixel' });
            assert.ok(listed.presets[0]!.fits.fits);
            const { renamed = {} } = await run<{ renamed?: Record<string, string> }>('apply_preset', {
              path: rel,
              layer: model.id,
              preset: 'presets/soft.layer.tsx',
            });
            const own = (id: string) => renamed[id] ?? id;
            model = {
              ...model,
              effects: [
                ...effects,
                { id: own('soften'), tag: 'Blur', attrs: { radius: '{4}' } },
                { id: own('shine'), tag: 'Glow', attrs: { radius: '{12}', opacity: '{0.5}' } },
              ],
            };
            break;
          }
          case 'move': {
            const fx = pick(effects);
            const rest = effects.filter((e) => e !== fx);
            const at = pick(rest.map((_, n) => n + 1).concat(0));
            if (rest.toSpliced(at, 0, fx).every((e, n) => e === effects[n])) break;
            await write({ edit: 'order', node: fx.id, after: at ? rest[at - 1]!.id : model.id });
            model = { ...model, effects: rest.toSpliced(at, 0, fx) };
            break;
          }
          case 'remove': {
            const fx = pick(effects);
            await write({ edit: 'delete', nodes: [fx.id] });
            model = { ...model, effects: effects.filter((e) => e !== fx) };
            break;
          }
          case 'key': {
            const fx = pick(effects);
            const attr = Object.keys(fx.attrs)[0]!;
            const value = `{[{at:0,value:0},{at:1,value:${(i + 1) / (steps + 1)}}]}`;
            await write({ edit: 'value', node: fx.id, attr, value });
            model = { ...model, effects: effects.map((e) => (e === fx ? { ...e, attrs: { ...e.attrs, [attr]: value } } : e)) };
            break;
          }
          case 'sound':
            await run('add_sound_effect', { composition: 'film', element: model.id, effect: 'HighPass', id: `hp${i}` });
            model = { ...model, sounds: [...sounds, `hp${i}`] };
            break;
          case 'quiet': {
            const s = pick(sounds);
            await run('edit_tsx', { path: rel, edit: { edit: 'delete', elements: [s] } });
            model = { ...model, sounds: sounds.filter((x) => x !== s) };
            break;
          }
          case 'rename':
            await run('edit_tsx', { path: rel, edit: { edit: 'rename', element: model.id, to: `clip${i}` } });
            model = { ...model, id: `clip${i}` };
            break;
          case 'undo': {
            const last = history.pop()!;
            await run('undo', {});
            assert.equal(read(), last.bytes);
            model = last.model;
            break;
          }
        }
        if (action !== 'undo' && prior !== model) {
          assert.notEqual(read(), before);
          history.push({ model: prior, bytes: before });
        }
        const now = element();
        check(now, model, first);
        assert.deepEqual(broken(now), []);
        assert.deepEqual((await compileTsx(dir, rel)).diagnostics, []);
      }
      t.diagnostic([...seen].join(', '));
    } catch (error) {
      t.diagnostic(`SEED=${seed} STEPS=${steps} ${trace.join(' ')}`);
      throw error;
    } finally {
      await ctx.renderer.close();
    }
  });

/** The element holds the model's sound effects, then its chain, and is otherwise as first written. */
function check(now: TsxEl, m: Model, first: TsxEl) {
  if (!m.sounds.length && !m.effects.length) return assert.deepEqual(now, { ...first, id: m.id });
  assert.deepEqual({ ...now, children: [] }, { ...first, id: m.id });
  const held = [...now.children];
  assert.deepEqual(
    held.splice(0, m.sounds.length).map((c) => [c.id, c.tag]),
    m.sounds.map((id) => [id, 'HighPass']),
  );
  let from = m.id;
  for (const fx of m.effects) {
    assert.deepEqual(held.shift(), { ...fx, attrs: { ...fx.attrs, in: `{ref("${from}")}` }, children: [] });
    from = fx.id;
  }
  assert.deepEqual(
    held.map((c) => [c.tag, c.attrs.in]),
    m.effects.length ? [['Output', `{ref("${from}")}`]] : [],
  );
}
