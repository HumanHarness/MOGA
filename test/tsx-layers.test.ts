// set_layers on a TSX composition (ops/registry/tsx-layers.ts): a layer row's switches as attributes of its element,
// each written only when set and taken away when cleared; a layer's node has none.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { tmpProject } from './helpers.ts';
import { registry } from '../ops/registry.ts';
import { createContext } from '../ops/context.ts';
import { parseTsx } from '../ops/tsx-parse.ts';

const SOURCE = `export default (
  <Composition id="film" width={1280} height={720} fps={30} duration={4}>
    <Rect id="ground" w={1280} h={720} x={640} y={360} fill="#101820" />
    <Group id="card">
      <Rect id="plate" start={1} duration={2} w={200} h={100} x={200} y={200} fill="#6b4f8a" />
    </Group>
  </Composition>
);
`;

test('set_layers writes the switches set, and takes away the ones cleared', async () => {
  const dir = tmpProject();
  fs.mkdirSync(path.join(dir, 'compositions'), { recursive: true });
  const file = path.join(dir, 'compositions', 'film.tsx');
  fs.writeFileSync(file, SOURCE);
  const ctx = createContext(dir);
  const run = (i: Record<string, unknown>) => registry.run('set_layers', { composition: 'film', ...i }, ctx);
  const attrs = () => parseTsx(fs.readFileSync(file, 'utf8')).root[0]!.children.map((c) => c.attrs);
  assert.deepEqual(await run({ elements: ['ground', 'card'], solo: true, label: 'red' }), { elements: ['ground', 'card'] });
  assert.deepEqual(
    attrs().map((a) => [a.solo, a.label]),
    [
      ['{true}', '"red"'],
      ['{true}', '"red"'],
    ],
  );
  await run({ elements: ['card'], solo: false, label: null, off: true });
  assert.deepEqual([attrs()[1]!.solo, attrs()[1]!.label, attrs()[1]!.off], [undefined, undefined, '{true}']);
  await assert.rejects(run({ elements: ['film'], off: true }), /no layer switches/);
});
