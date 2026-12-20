// Replay with SEED=2308 STEPS=60 node --import ./test/home.ts --test test/text-effects-monkey.test.ts
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { EFFECT_PRESETS, presetFits } from '../core/effect-presets.ts';
import { textAt } from '../core/tsx-text.ts';
import { createContext } from '../ops/context.ts';
import { registry } from '../ops/registry.ts';
import { compileTsx } from '../ops/tsx-compile.ts';
import { parseTsx } from '../ops/tsx-parse.ts';
import { shownPick, type TsxPick } from '../studio/features/tsx-pick.ts';
import { tmpProject } from './helpers.ts';
import { seeded } from './large-project.ts';

const seed = Number(process.env.SEED ?? 2308);
const steps = Number(process.env.STEPS ?? 60);
const rel = 'compositions/film.tsx';
const source = `export default (<Composition id="film" width={640} height={360} fps={30} duration={3}>
  <Text id="title" text="Sunrise" size={74} color="#ff9900" start={0.25} duration={2}
    rotate={8} x={[{at:0,value:270},{at:1,value:320}]} y={180} />
</Composition>);`;
type Fx = { id: string; tag: string; attrs: Record<string, string> };
type Model = { words: string; effects: Fx[] | null };
type Action = 'select' | 'add' | 'repeat' | 'remove' | 'undo' | 'sound' | 'key' | 'edit';

test(`text effects through the registry, seed ${seed}`, async (t) => {
  const dir = tmpProject();
  const file = path.join(dir, rel);
  fs.writeFileSync(file, source);
  const ctx = createContext(dir);
  const read = () => fs.readFileSync(file, 'utf8');
  const original = parseTsx(source).root[0]!.children[0]!;
  const run = (op: string, input: Record<string, unknown>) => registry.run(op, input, ctx);
  const write = (edit: object) => run('write_tsx_nodes', { path: rel, layer: 'title', edit });
  const random = seeded(seed);
  const pick = <T>(choices: readonly T[]) => choices[Math.floor(random() * choices.length)]!;
  const trace: string[] = [];
  const history: { model: Model; bytes: string }[] = [];
  let model: Model = { words: 'Sunrise', effects: null };
  let selection: TsxPick = { kind: 'none' };
  const seen = new Set<Action>();
  try {
    for (let i = 0; i < steps; i++) {
      const before = read();
      const tree = parseTsx(before);
      const effects = model.effects;
      const enabled = new Set<Action>();
      if (selection.kind === 'none') enabled.add('select');
      else {
        enabled.add('sound');
        if (!effects?.length) enabled.add('add');
        else {
          if (effects.length < 5) enabled.add('repeat');
          enabled.add('remove');
          enabled.add('key');
        }
        if (effects) enabled.add('edit');
        if (history.length) enabled.add('undo');
      }
      const action = pick([...enabled]);
      trace.push(action);
      seen.add(action);
      const prior = model;
      switch (action) {
        case 'select':
          selection = shownPick({ kind: 'layer', layer: 'title' }, tree);
          assert.equal(selection.kind, 'layer');
          break;
        case 'sound':
          await assert.rejects(run('add_sound_effect', { composition: 'film', element: 'title', effect: 'HighPass' }), /<Audio> or a <Video>/);
          assert.equal(read(), before);
          break;
        case 'undo': {
          const last = history.pop()!;
          await run('undo', {});
          assert.equal(read(), last.bytes);
          model = last.model;
          break;
        }
        case 'add':
        case 'repeat': {
          const preset = pick(EFFECT_PRESETS);
          trace.push(preset.id);
          assert.ok(presetFits(tree.root[0]!.children[0]!, preset).ok);
          const node = { id: 'fx' + i, tag: preset.tag, attrs: preset.attrs };
          await write({ edit: 'add', node });
          model = { ...model, effects: [...(effects ?? []), node] };
          break;
        }
        case 'remove': {
          const fx = pick(effects!);
          trace.push(fx.id);
          await write({ edit: 'delete', nodes: [fx.id] });
          model = { ...model, effects: effects!.filter((e) => e !== fx) };
          break;
        }
        case 'key': {
          const fx = pick(effects!);
          const attr = Object.keys(fx.attrs)[0]!;
          const value = `{[{at:0,value:0},{at:1,value:${(i + 1) / (steps + 1)}}]}`;
          trace.push(fx.id + '.' + attr);
          await write({ edit: 'value', node: fx.id, attr, value });
          model = { ...model, effects: effects!.map((e) => (e === fx ? { ...e, attrs: { ...e.attrs, [attr]: value } } : e)) };
          break;
        }
        case 'edit': {
          const words = 'Sunrise ' + i;
          await write({ edit: 'value', node: 'title-text', attr: 'text', value: JSON.stringify(words) });
          model = { ...model, words };
          break;
        }
      }
      if (action !== 'undo' && prior !== model) {
        assert.notEqual(read(), before);
        history.push({ model: prior, bytes: before });
      }
      const current = parseTsx(read());
      assert.deepEqual(shownPick(selection, current), selection);
      const title = current.root[0]!.children[0]!;
      const chain = model.effects;
      if (chain === null) assert.deepEqual(title, original);
      else {
        assert.equal(title.tag, 'Layer');
        const { text: _text, color, size, ...pose } = original.attrs;
        assert.deepEqual(title.attrs, pose);
        assert.deepEqual(textAt(current, ['title-text', 'title'], 'title'), { layer: 'title', node: 'title-text', attr: 'text', text: model.words });
        const [words, draw, ...tail] = title.children;
        assert.deepEqual(words?.attrs, { color, size, text: JSON.stringify(model.words) });
        assert.equal(draw?.tag, 'Draw');
        assert.equal(draw?.attrs.in, '{[ref("title-text")]}');
        let from = draw!.id;
        for (const fx of chain) {
          assert.deepEqual(tail.shift(), { ...fx, attrs: { ...fx.attrs, in: `{ref("${from}")}` }, children: [] });
          from = fx.id;
        }
        assert.deepEqual(
          tail.map((n) => [n.tag, n.attrs.in]),
          [['Output', `{ref("${from}")}`]],
        );
      }
      assert.deepEqual((await compileTsx(dir, rel)).diagnostics, []);
    }
    t.diagnostic([...seen].join(', '));
    if (seed === 2308 && steps === 60) assert.deepEqual(seen, new Set(['select', 'add', 'repeat', 'remove', 'undo', 'sound', 'edit', 'key']));
  } catch (error) {
    t.diagnostic(`SEED=${seed} STEPS=${steps} ${trace.join(' ')}`);
    throw error;
  } finally {
    await ctx.renderer.close();
  }
});
