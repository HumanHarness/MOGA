// A filter drawn in steps (docs/decisions/nodes.md, `<Step>`) through the operations: read with its steps under it, one
// step's value keyed in one edit, and the rest of the file left as it was written.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { tmpProject } from './helpers.ts';
import { registry } from '../ops/registry.ts';
import { createContext } from '../ops/context.ts';
import { parseTsx } from '../ops/tsx-parse.ts';
import { hasTime } from '../core/tsx-time.ts';
import { graphOf } from '../core/node-edits.ts';
import type { TsxEl } from '../core/tsx-tree.ts';
import { compileTsx } from '../ops/tsx-compile.ts';

const SOURCE = `export default (
  <Composition id="film" width={1280} height={720} fps={30} duration={4}>
    <Layer id="sign" x={640} y={360}>
      <Rect id="plate" w={400} h={200} fill="#ffd27a" />
      <Draw id="draw" in={[ref('plate')]} />
      <Shader
        id="glow"
        in={ref('draw')}
        linear
        reach={40}
        uLight={ref('soft')}
        frag={\`uniform sampler2D uIn;
uniform sampler2D uLight;
void main() {
  vec2 uv = gl_FragCoord.xy / uRes;
  gl_FragColor = texture2D(uIn, uv) + texture2D(uLight, uv);
}\`}
      >
        <Step
          id="soft"
          resolution={0.5}
          uAmount={0.4}
          frag={\`uniform sampler2D uIn;
uniform float uAmount;
void main() {
  gl_FragColor = texture2D(uIn, gl_FragCoord.xy / uRes) * uAmount;
}\`}
        />
      </Shader>
      <Output id="out" in={ref('glow')} />
    </Layer>
  </Composition>
);
`;

test('a step is read under its shader, and its values are edited like any element', async () => {
  const dir = tmpProject();
  fs.mkdirSync(path.join(dir, 'compositions'), { recursive: true });
  const file = path.join(dir, 'compositions', 'film.tsx');
  fs.writeFileSync(file, SOURCE);
  const layer = parseTsx(SOURCE).root[0]!.children[0]!;
  const glow = layer.children.find((c) => c.id === 'glow')!;
  assert.deepEqual(
    glow.children.map((c) => [c.tag, c.id, hasTime(c)]),
    [['Step', 'soft', false]],
  );
  // the layer's graph has the filter as its one effect; the step is inside it, not a node of the layer
  const graph = graphOf(layer);
  assert.deepEqual(
    graph.effects.map((e) => e.id),
    ['glow'],
  );
  assert.deepEqual(
    graph.nodes.map((n) => n.id),
    ['plate'],
  );

  const ctx = createContext(dir);
  await registry.run(
    'set_tsx_attrs',
    { path: 'compositions/film.tsx', sets: [{ element: 'soft', attr: 'uAmount', value: '{[{ at: 0, value: 0 }, { at: 1, value: 1 }]}' }] },
    ctx,
  );
  // the step's one value is keyed, and every other attribute, each shader's source with them, is as it was
  const flat = (e: TsxEl): [string, Record<string, string>][] => [[e.id, { ...e.attrs }], ...e.children.flatMap(flat)];
  const want = flat(parseTsx(SOURCE).root[0]!);
  want.find(([id]) => id === 'soft')![1].uAmount = '[{at: 0, value: 0}, {at: 1, value: 1}]';
  const got = flat(parseTsx(fs.readFileSync(file, 'utf8')).root[0]!);
  const same = (v: string) => v.replace(/^\{([\s\S]*)\}$/, '$1');
  for (const list of [want, got]) for (const [, a] of list) for (const k in a) a[k] = same(a[k]!);
  assert.deepEqual(got, want);
});

const seed = Number(process.env.MOGA_SHADER_SEED ?? 2253);
test(`shader operation monkey (MOGA_SHADER_SEED=${seed})`, async (t) => {
  let state = seed;
  const next = (n: number) => (state = (Math.imul(state, 1664525) + 1013904223) >>> 0) % n;
  const dir = tmpProject();
  const ctx = createContext(dir);
  t.after(() => ctx.renderer.close());
  const rel = 'compositions/film.tsx';
  const file = path.join(dir, rel);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const sample = 'uniform sampler2D uIn; void main() { gl_FragColor = texture2D(uIn, gl_FragCoord.xy / uRes); }';
  const first = `<Step id="base" w={1} h={1} frag="${sample}" />`;
  fs.writeFileSync(
    file,
    SOURCE.replace('<Step', first + '\n        <Step')
      .replace('resolution={0.5}', 'w={1} h={1} uBase={ref("base")}')
      .replace('uniform float uAmount;', 'uniform sampler2D uBase; uniform float uAmount;')
      .replace('texture2D(uIn, gl_FragCoord.xy / uRes) * uAmount', 'texture2D(uBase, gl_FragCoord.xy / uRes) * uAmount'),
  );
  const run = (op: string, input: Record<string, unknown>) => registry.run(op, { path: rel, ...input }, ctx);
  const check = async (code?: string, element?: string, param?: string) => {
    const result = await compileTsx(dir, rel);
    const errors = result.diagnostics.filter((d) => d.severity === 'error');
    if (!code) {
      assert.deepEqual(errors, []);
      assert.ok(result.composition);
      return;
    }
    const d = errors.find((x) => x.code === code && x.element === element && x.param === param);
    assert.ok(d, JSON.stringify(errors));
    assert.ok(
      fs
        .readFileSync(file, 'utf8')
        .split('\n')
        [d.line - 1]!.includes(param === 'h' ? '<Step' : param!),
    );
  };
  await check();
  const before = fs.readFileSync(file, 'utf8');
  await assert.rejects(
    run('set_tsx_attrs', {
      sets: [
        { element: 'soft', attr: 'w', value: '{7}' },
        { element: 'missing', attr: 'h', value: '{8}' },
      ],
    }),
    /missing/,
  );
  assert.equal(fs.readFileSync(file, 'utf8'), before);
  const cases = ['partial', 'base', 'soft', 'gone', 'zero', 'fraction', 'side', 'exact', 'over', 'mixed', 'forward', 'update'];
  let previous = '';
  while (cases.length) {
    const action = cases.splice(next(cases.length), 1)[0]!;
    t.diagnostic(action);
    const w = ({ zero: 0, fraction: 1.5, side: 2049, exact: 2048, over: 2048 } as Record<string, number>)[action] ?? 1 + next(128);
    const h = action === 'over' ? 2048 : action === 'exact' ? 2047 : 1 + next(128);
    const ref = ['soft', 'gone'].includes(action) ? action : 'base';
    const set = (element: string, attr: string, value: string | null) => ({ element, attr, value });
    const sets = [
      set('base', 'w', action === 'exact' ? '{2048}' : '{1}'),
      set('soft', 'w', `{${w}}`),
      set('soft', 'h', action === 'partial' ? null : `{${h}}`),
      set('soft', 'resolution', action === 'mixed' ? '{1}' : null),
      set('soft', 'uBase', `{ref("${ref}")}`),
      set('base', 'uNext', action === 'forward' ? '{ref("soft")}' : null),
    ].filter((x) => x.value !== null || x.attr === 'h' || (x.attr === 'resolution' ? previous === 'mixed' : previous === 'forward'));
    await run('set_tsx_attrs', { sets });
    previous = action;
    if (action === 'forward') await check('node-missing', 'base', 'uNext');
    else if (ref !== 'base') await check('node-missing', 'soft', 'uBase');
    else if (action === 'partial') await check('out-of-range', 'soft', 'h');
    else if (action === 'mixed') await check('out-of-range', 'soft', 'resolution');
    else if (!Number.isInteger(w) || w < 1 || w > 2048 || w * h + 1 > 2048 ** 2) await check('out-of-range', 'soft', 'w');
    else await check();
  }
  await run('edit_tsx', { edit: { edit: 'delete', elements: ['base', 'soft'] } });
  await check('node-missing', 'glow', 'uLight');
  await run('set_tsx_attrs', {
    sets: [
      { element: 'glow', attr: 'uLight', value: null },
      { element: 'glow', attr: 'frag', value: JSON.stringify(sample) },
    ],
  });
  await check();
  await run('set_tsx_attr', { element: 'glow', attr: 'frag', value: '"void main() { gl_FragColor = vec4(1.0); }"' });
  await check();
});
