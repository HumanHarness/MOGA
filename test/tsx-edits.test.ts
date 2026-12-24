// edit_tsx (core/tsx-edits.ts, ops/tsx-nodes.ts editTsx): an element added under a parent at a place, deleted, moved
// to another parent, renamed, or one attribute set, each printed back to the file and read back the same; a layer's
// nodes left to write_tsx_nodes; every refusal leaving the file as it was.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { editTree } from '../core/tsx-edits.ts';
import type { TsxEl, TsxTree } from '../core/tsx-tree.ts';
import { editTsx, readTsx } from '../ops/tsx-nodes.ts';
import { parseTsx } from '../ops/tsx-parse.ts';

const SOURCE = `export default (
  <Composition id="film" width={1280} height={720} fps={30} duration={4}>
    <Group id="card" x={100}>
      <Rect id="plate" w={200} h={100} fill="#6b4f8a" />
      <Text id="title" text="Hello" size={40} />
    </Group>
    <Group id="side">
      <Text id="title" text="Side" size={20} />
    </Group>
    <Layer id="badge" x={420} y={360}>
      <Rect id="bar" w={60} h={180} fill="#2a3a6a" />
      <Draw id="badge-draw" in={[ref('bar')]} />
      <Output id="badge-out" in={ref('badge-draw')} />
    </Layer>
  </Composition>
);
`;
const tree = () => parseTsx(SOURCE);
const kids = (t: TsxTree, ...ids: string[]): string[] => {
  let els: TsxEl[] = t.root;
  for (const id of ids) els = els.find((e) => e.id === id)!.children;
  return els.map((e) => e.id);
};
const ok = (r: ReturnType<typeof editTree>): TsxTree => {
  assert.ok(r.ok, r.ok ? '' : r.why);
  return r.tree;
};

test('the root takes elements by its id, though an element in it has the same one', () => {
  const same = parseTsx(SOURCE.replace('id="side"', 'id="film"'));
  const added = ok(editTree(same, { edit: 'add', parent: 'film', element: { tag: 'Rect', id: 'new' } }));
  assert.deepEqual(kids(added, 'film'), ['card', 'film', 'badge', 'new']);
  assert.deepEqual(kids(added, 'film', 'film'), ['title']);
  const moved = ok(editTree(same, { edit: 'move', element: 'film/card/plate', to: 'film' }));
  assert.deepEqual(kids(moved, 'film'), ['card', 'film', 'badge', 'plate']);
  // the element of that id by its path; bare, an edit of an element still asks which one
  assert.deepEqual(kids(ok(editTree(same, { edit: 'add', parent: 'film/film', element: { tag: 'Rect', id: 'new' } })), 'film', 'film'), ['title', 'new']);
  assert.ok(!editTree(same, { edit: 'delete', elements: ['film'] }).ok);
});

test('an element is added under its parent at its place, with a free id from its tag when given none', () => {
  let t = ok(editTree(tree(), { edit: 'add', parent: 'card', element: { tag: 'Rect', attrs: { w: '{ 10 }', fill: '"#fff"' } }, at: 1 }));
  assert.deepEqual(kids(t, 'film', 'card'), ['plate', 'rect', 'title']);
  t = ok(editTree(t, { edit: 'add', parent: 'card', element: { tag: 'Rect' } }));
  assert.deepEqual(kids(t, 'film', 'card'), ['plate', 'rect', 'title', 'rect-2']);
  const r = t.root[0]!.children[0]!.children[1]!;
  assert.deepEqual(r.attrs, { w: '{10}', fill: '"#fff"' });
});

test('elements are deleted with all they hold; moved to another parent at a place; renamed', () => {
  let t = ok(editTree(tree(), { edit: 'delete', elements: ['plate', 'side'] }));
  assert.deepEqual(kids(t, 'film'), ['card', 'badge']);
  t = ok(editTree(tree(), { edit: 'move', element: 'plate', to: 'side', at: 0 }));
  assert.deepEqual(kids(t, 'film', 'card'), ['title']);
  assert.deepEqual(kids(t, 'film', 'side'), ['plate', 'title']);
  t = ok(editTree(tree(), { edit: 'move', element: 'film/card/title', to: 'card', at: 0 }));
  assert.deepEqual(kids(t, 'film', 'card'), ['title', 'plate']);
  t = ok(editTree(tree(), { edit: 'rename', element: 'film/side/title', to: 'caption' }));
  assert.deepEqual(kids(t, 'film', 'side'), ['caption']);
});

test('refused with why: a layer node, the root, a taken id, a place out of range, inside itself, a bad tag or value', () => {
  const no = (e: Parameters<typeof editTree>[1], why: RegExp) => {
    const r = editTree(tree(), e);
    assert.ok(!r.ok && why.test(r.why), r.ok ? 'taken' : r.why);
  };
  no({ edit: 'add', parent: 'badge', element: { tag: 'Rect' } }, /write_tsx_nodes/);
  no({ edit: 'delete', elements: ['bar'] }, /write_tsx_nodes/);
  no({ edit: 'rename', element: 'bar', to: 'x' }, /write_tsx_nodes/);
  no({ edit: 'move', element: 'bar', to: 'card' }, /write_tsx_nodes/);
  no({ edit: 'move', element: 'plate', to: 'badge' }, /layer/);
  no({ edit: 'delete', elements: ['film'] }, /root/);
  no({ edit: 'delete', elements: ['title'] }, /2 elements/);
  no({ edit: 'add', parent: 'card', element: { tag: 'Rect', id: 'plate' } }, /taken/);
  no({ edit: 'add', parent: 'card', element: { tag: 'Rect' }, at: 9 }, /0 to 2/);
  no({ edit: 'add', parent: 'card', element: { tag: 'not a tag' } }, /tag/);
  no({ edit: 'add', parent: 'card', element: { tag: 'Rect', attrs: { w: '10' } } }, /neither/);
  no({ edit: 'move', element: 'card', to: 'card' }, /inside itself/);
  no({ edit: 'move', element: 'film/side/title', to: 'card' }, /taken/);
  no({ edit: 'rename', element: 'plate', to: 'title' }, /taken/);
  no({ edit: 'rename', element: 'plate', to: '9x' }, /not an id/);
});

test('edit_tsx writes the file and reads back the same; a refused edit leaves it as it was', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-tsx-edits-'));
  fs.mkdirSync(path.join(dir, 'compositions'));
  const file = path.join(dir, 'compositions/film.tsx');
  fs.writeFileSync(file, SOURCE);
  const w = editTsx(dir, 'compositions/film.tsx', { edit: 'move', element: 'plate', to: 'side' });
  assert.equal(fs.readFileSync(file, 'utf8'), w.text);
  assert.deepEqual(readTsx(dir, 'compositions/film.tsx').tree, w.tree);
  const before = fs.readFileSync(file, 'utf8');
  assert.throws(() => editTsx(dir, 'compositions/film.tsx', { edit: 'delete', elements: ['nope'] }), /no element `nope`/);
  assert.equal(fs.readFileSync(file, 'utf8'), before);
});

test('renaming a layout target follows the component binding and leaves local node wires and strings alone', () => {
  const t = parseTsx(`import Part from './part.tsx';
    export default (<Composition id="c">
      <Row id="line"><Rect id="seat"/></Row>
      <Part id="a" slotOf={ref("seat")} text="seat"/>
      <Layer id="art"><Draw id="ink" in={ref("other")} /></Layer>
    </Composition>);`);
  const root = ok(editTree(t, { edit: 'rename', element: 'seat', to: 'place' })).root[0]!;
  assert.deepEqual(root.children[1]!.attrs, { slotOf: "{ref('place')}", text: '"seat"' });
  assert.equal(root.children[2]!.children[0]!.attrs.in, '{ref("other")}');
});
