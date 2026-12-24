// SEED=2312 STEPS=60 node scripts/tests.ts fast test/key-toggle-monkey.test.ts
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { tmpProject } from './helpers.ts';
import { seeded } from './large-project.ts';
import { createContext } from '../ops/context.ts';
import { registry } from '../ops/registry.ts';
import { parseTsx } from '../ops/tsx-parse.ts';
import type { ElementParams } from '../core/params.ts';
import { attributes, editParamKeys, tsxParams } from '../studio/features/tsx-keys.ts';
import { tsxKeyToggle } from '../studio/features/timeline-tree.ts';

const seed = Number(process.env.SEED ?? 2312);
const steps = Number(process.env.STEPS ?? 60);
const file = 'compositions/film.tsx';
const values = { opacity: 1, x: 120 };
type Field = keyof typeof values;
type Action = 'select' | 'seek' | 'first' | 'add' | 'last' | 'remove' | 'undo';

for (const surface of ['preview', 'layer', 'clip'] as const)
  test(`keyframe toggles on a ${surface}, seed ${seed}`, async () => {
    const random = seeded(seed);
    const dir = tmpProject();
    const abs = path.join(dir, file);
    const text = '<Text id="title" text="Hello" weight={500} rotate={t => t * 90} x={120} start={1} duration={3} />';
    const track = surface === 'clip';
    const element = track ? 'main/title' : 'title';
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    fs.writeFileSync(
      abs,
      `export default (<Composition id="film" width={640} height={360} fps={30} duration={5} ${track ? 'timeline="tracks"' : ''}>
    ${track ? '<Track id="main">' + text + '</Track>' : text}</Composition>);`,
    );
    const ctx = createContext(dir);
    const run = (op: string, input: Record<string, unknown>) => registry.run(op, input, ctx);
    let field: Field = 'opacity';
    // Frames span before clip start (start=1s -> f30), inside [f30, f120], and after end (f135)
    const frames = [15, 27, 45, 75, 135];
    let frame = 15;
    let expected: Record<Field, number[]> = { opacity: [], x: [] };
    const history: (typeof expected)[] = [];
    const trace: string[] = [];
    const covered = new Set<Action>();
    const read = async () => {
      const tree = parseTsx(fs.readFileSync(abs, 'utf8'));
      const title = tree.root[0]!.children[0]!;
      const p: ElementParams =
        surface === 'preview'
          ? tsxParams(file, tree, true)
          : ((await registry.run('element_params', { composition: 'film', element, t: frame / 30 - 1 }, ctx)) as ElementParams);
      assert.equal(p.start, surface === 'preview' ? 0 : 1);
      const param = (name: string) => p.params.find((x) => x.prop === name);
      for (const name of ['weight', 'rotate', 'start']) assert.ok(!param(name)?.keyable, name);
      for (const name of ['opacity', 'x'] as const) {
        const x = param(name);
        assert.ok(x?.keyable, name);
        assert.equal(x.value, values[name]);
        assert.deepEqual(
          (x.stops ?? []).map((s) => [Math.round((p.start + s.t) * 30), s.v]),
          expected[name].map((f) => [f, values[name]]),
        );
      }
      return { p, x: param(field)!, src: surface === 'preview' ? attributes(title, tree)[field] : undefined };
    };
    try {
      let state = await read();
      for (let i = 0; i < steps; i++) {
        const keys = expected[field];
        const here = keys.includes(frame);
        const enabled = new Set<Action>(['select', 'seek']);
        if (history.length) enabled.add('undo');
        enabled.add(here ? (keys.length === 1 ? 'last' : 'remove') : keys.length ? 'add' : 'first');
        const unseen = [...enabled].filter((a) => !covered.has(a));
        const choices = unseen.length ? unseen : [...enabled];
        const action = choices[Math.floor(random() * choices.length)]!;
        trace.push(`${action} ${field}@${frame}`);
        covered.add(action);
        if (action === 'select') field = field === 'opacity' ? 'x' : 'opacity';
        else if (action === 'seek') {
          const others = frames.filter((f) => f !== frame);
          frame = others[Math.floor(random() * others.length)]!;
        } else if (action === 'undo') {
          await run('undo', {});
          expected = history.pop()!;
        } else {
          const { x, p, src } = state;
          const t = Math.round((frame / 30 - p.start) * 30) / 30;
          if (surface === 'preview') {
            const change = editParamKeys(x, src, here ? { t, remove: true } : { t, value: x.value }, p.fps);
            assert.ok('src' in change);
            await run('set_tsx_attr', { path: file, element, attr: field, value: change.src });
          } else {
            const stops = x.stops ?? [];
            const change = tsxKeyToggle(
              stops,
              stops.find((s) => Math.round(s.t * 30) === Math.round(t * 30)),
              t,
              x.value,
            );
            if (change.op === 'set_param') await run(change.op, { composition: 'film', element, name: field, ...change.input });
            else await run(change.op, { path: file, element, attr: field, value: change.value });
          }
          history.push(expected);
          expected = { ...expected, [field]: here ? keys.filter((f) => f !== frame) : [...keys, frame].sort((a, b) => a - b) };
        }
        state = await read();
      }
      if (seed === 2312 && steps === 60) {
        for (const action of ['select', 'seek', 'first', 'last', 'undo'] as const) assert.ok(covered.has(action), action);
      }
    } catch (cause) {
      throw new Error(`SEED=${seed} STEPS=${steps} ${surface}: ${trace.join(', ')}`, { cause });
    }
  });
