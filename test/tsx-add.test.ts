// add_elements on a TSX composition (ops/registry/tsx-add.ts): a text and a shape one after another, a TSX composition
// imported and drawn for its own length, all in a file the compiler takes; what it cannot add is refused.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { tmpProject } from './helpers.ts';
import { registry } from '../ops/registry.ts';
import { createContext } from '../ops/context.ts';
import { parseTsx } from '../ops/tsx-parse.ts';
import type { Lint } from '../core/chat-rpc.ts';

const comp = (id: string, duration: number) => `export default (
  <Composition id="${id}" width={1280} height={720} fps={30} duration={${duration}}>
    <Rect id="ground" w={1280} h={720} x={640} y={360} fill="#101820" />
  </Composition>
);
`;

test('add_elements writes new elements one after another, and imports a composition it nests', async () => {
  const dir = tmpProject();
  fs.mkdirSync(path.join(dir, 'compositions'), { recursive: true });
  const file = path.join(dir, 'compositions', 'film.tsx');
  fs.writeFileSync(file, comp('film', 10));
  fs.writeFileSync(path.join(dir, 'compositions', 'end-card.tsx'), comp('end-card', 2));
  const ctx = createContext(dir);
  const r = (await registry.run(
    'add_elements',
    { composition: 'film', start: 1, end: 2.5, text: 'Hello', items: [{ kind: 'text' }, { kind: 'shape' }, { composition: 'end-card' }] },
    ctx,
  )) as { elements: { element: string; start: number; end: number }[] };
  assert.deepEqual(r.elements, [
    { element: 'text', start: 1, end: 2.5 },
    { element: 'shape', start: 2.5, end: 4 },
    { element: 'end-card', start: 4, end: 6 },
  ]);
  const tree = parseTsx(fs.readFileSync(file, 'utf8'));
  assert.deepEqual(
    tree.tops.map((t) => t.src),
    ['import EndCard from "./end-card.tsx";'],
  );
  // a text and a shape have no time of their own: a group holds each for it; a composition has its own
  assert.deepEqual(
    tree.root[0]!.children.map((c) => [c.tag, c.id, c.children.map((k) => k.tag).join()]),
    [
      ['Rect', 'ground', ''],
      ['Group', 'text@time', 'Text'],
      ['Group', 'shape@time', 'Rect'],
      ['EndCard', 'end-card', ''],
    ],
  );
  assert.equal(tree.root[0]!.children[1]!.children[0]!.attrs.text, '"Hello"');
  const lint = (await registry.run('lint', { composition: 'film' }, ctx)) as Lint;
  assert.equal(lint.errors, 0, JSON.stringify(lint.issues));
  // stacked, just above a row
  await registry.run('add_elements', { composition: 'film', start: 0, layout: 'stack', row: 'ground', items: [{ kind: 'text' }, { kind: 'text' }] }, ctx);
  assert.deepEqual(
    parseTsx(fs.readFileSync(file, 'utf8'))
      .root[0]!.children.map((c) => c.id)
      .slice(0, 3),
    ['ground', 'text-2@time', 'text-3@time'],
  );
  await assert.rejects(registry.run('add_elements', { composition: 'film', start: 0, items: [{ kind: 'adjustment' }] }, ctx), /not yet/);
  await assert.rejects(registry.run('add_elements', { composition: 'film', start: 0, items: [{ composition: 'film' }] }, ctx), /cannot show itself/);
});
