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
