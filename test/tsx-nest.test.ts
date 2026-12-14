// nest_elements on a TSX composition (ops/registry/tsx-nest.ts): the elements picked moved into a new TSX composition
// that starts at the first of them, imported and drawn in their place; both files compile and draw what was drawn.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { tmpProject } from './helpers.ts';
import { registry } from '../ops/registry.ts';
import { createContext } from '../ops/context.ts';
import { parseTsx } from '../ops/tsx-parse.ts';
import type { Lint } from '../core/chat-rpc.ts';
import type { PlacedFrame } from '../core/timeline-rpc.ts';

const SOURCE = `export default (
  <Composition id="film" width={1280} height={720} fps={30} duration={4}>
    <Rect id="ground" w={1280} h={720} x={640} y={360} fill="#101820" />
    <Group id="card" start={1} duration={2}>
      <Rect id="plate" w={200} h={100} x={[{ at: 0, value: 200 }, { at: 2, value: 1000 }]} y={200} fill="#6b4f8a" />
    </Group>
    <Group id="badge" start={1.5} duration={2}>
      <Ellipse id="dot" w={40} h={40} x={100} y={100} fill="#fff" />
    </Group>
  </Composition>
);
`;

test('nest_elements moves elements into a new TSX composition drawn in their place', async () => {
  const dir = tmpProject();
  fs.mkdirSync(path.join(dir, 'compositions'), { recursive: true });
  const file = path.join(dir, 'compositions', 'film.tsx');
  fs.writeFileSync(file, SOURCE);
  const ctx = createContext(dir);
  const at = async (composition: string, t: number) =>
    ((await registry.run('elements_at', { composition, t }, ctx)) as PlacedFrame).elements.map((e) => [e.element, e.box]);
  const before = await at('film', 2);
  const r = await registry.run('nest_elements', { composition: 'film', elements: ['badge', 'card'], name: 'card-part' }, ctx);
  assert.deepEqual(r, {
    composition: 'compositions/film.tsx',
    element: 'card-part',
    nested: 'compositions/card-part.tsx',
    moved: ['badge', 'card'],
    start: 1,
    end: 3.5,
  });
  const outer = parseTsx(fs.readFileSync(file, 'utf8'));
  assert.deepEqual(
    outer.tops.map((t) => t.src),
    ['import CardPart from "./card-part.tsx";'],
  );
  assert.deepEqual(
    outer.root[0]!.children.map((c) => [c.tag, c.id, c.attrs.start, c.attrs.duration]),
    [
      ['Rect', 'ground', undefined, undefined],
      ['CardPart', 'card-part', '{1}', '{2.5}'],
    ],
  );
  const inner = parseTsx(fs.readFileSync(path.join(dir, 'compositions', 'card-part.tsx'), 'utf8')).root[0]!;
  assert.deepEqual(
    inner.children.map((c) => [c.id, c.attrs.start]),
    [
      ['card', '{0}'],
      ['badge', '{0.5}'],
    ],
  );
  for (const c of ['film', 'card-part']) {
    const lint = (await registry.run('lint', { composition: c }, ctx)) as Lint;
    assert.equal(lint.errors, 0, `${c}: ${JSON.stringify(lint.issues)}`);
  }
  // the shapes drawn where they were (the new element adds a box around what it holds)
  const boxes = (xs: unknown[][]) =>
    xs
      .filter((x) => ['ground', 'plate', 'dot'].includes((x[0] as string).split('/').at(-1)!))
      .map((x) => `${(x[0] as string).split('/').at(-1)} ${JSON.stringify(x[1])}`)
      .sort();
  assert.deepEqual(boxes(await at('film', 2)), boxes(before));
  await assert.rejects(registry.run('nest_elements', { composition: 'film', elements: ['ground'], name: 'card-part' }, ctx), /exists already/);
});
