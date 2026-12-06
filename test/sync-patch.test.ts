// Live sync's changes per property (core/sync-patch.ts): two copies that change different properties, or different
// elements, both keep their change; an element deleted in one drops the other's change inside it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { apply, applyAll, diff, type Files } from '../core/sync-patch.ts';

const comp = () => ({
  meta: { title: 'A', fps: 30 },
  scenes: [
    {
      id: 's1',
      layers: [
        { id: 'a', props: { x: 1, y: 2 } },
        { id: 'b', props: { x: 3 } },
      ],
    },
  ],
});

test('a diff applied to the old value gives the new one', () => {
  const a = comp();
  const b = comp();
  b.meta.title = 'B';
  b.scenes[0]!.layers[0]!.props.x = 9;
  b.scenes[0]!.layers.push({ id: 'c', props: { x: 5 } });
  b.scenes[0]!.layers.reverse();
  delete (b.meta as Record<string, unknown>).fps;
  const files: Files = { 'c.json': a };
  applyAll(files, diff('c.json', a, b));
  assert.deepEqual(files['c.json'], b);
});

test('items of an id-keyed array are addressed by id, not position', () => {
  const a = comp();
  const b = comp();
  b.scenes[0]!.layers[1]!.props.x = 7;
  const changes = diff('c.json', a, b);
  assert.deepEqual(changes, [{ file: 'c.json', path: ['scenes', '#s1', 'layers', '#b', 'props', 'x'], value: 7 }]);
});

test('two copies changing different elements both keep their change', () => {
  const base = comp();
  const mine = comp();
  mine.scenes[0]!.layers[0]!.props.x = 10;
  const theirs = comp();
  theirs.scenes[0]!.layers[1]!.props.x = 30;
  theirs.scenes[0]!.layers.unshift({ id: 'n', props: { x: 0 } });
  const room: Files = { 'c.json': structuredClone(base) };
  applyAll(room, diff('c.json', base, theirs));
  applyAll(room, diff('c.json', base, mine));
  const got = room['c.json'] as ReturnType<typeof comp>;
  assert.deepEqual(
    got.scenes[0]!.layers.map((l) => [l.id, l.props.x]),
    [
      ['n', 0],
      ['a', 10],
      ['b', 30],
    ],
  );
});

test('the same property: the change applied last wins', () => {
  const base = comp();
  const one = comp();
  one.meta.title = 'one';
  const two = comp();
  two.meta.title = 'two';
  const room: Files = { 'c.json': structuredClone(base) };
  applyAll(room, diff('c.json', base, one));
  applyAll(room, diff('c.json', base, two));
  assert.equal((room['c.json'] as ReturnType<typeof comp>).meta.title, 'two');
});

test('a change inside an element another copy deleted is dropped, never bringing part of it back', () => {
  const base = comp();
  const gone = comp();
  gone.scenes[0]!.layers.splice(0, 1);
  const mine = comp();
  mine.scenes[0]!.layers[0]!.props.y = 99;
  const room: Files = { 'c.json': structuredClone(base) };
  applyAll(room, diff('c.json', base, gone));
  const applied = applyAll(room, diff('c.json', base, mine));
  assert.equal(applied.length, 0);
  assert.deepEqual(
    (room['c.json'] as ReturnType<typeof comp>).scenes[0]!.layers.map((l) => l.id),
    ['b'],
  );
});

test('files are made and removed whole', () => {
  const files: Files = {};
  assert.ok(apply(files, { file: 'locales/en.json', path: [], value: { hi: 'hello' } }));
  assert.ok(apply(files, { file: 'TASTE.md', path: [], value: '# taste\n' }));
  assert.ok(apply(files, { file: 'locales/en.json', path: [], del: true }));
  assert.deepEqual(files, { 'TASTE.md': '# taste\n' });
  assert.deepEqual(diff('TASTE.md', '# a\n', '# b\n'), [{ file: 'TASTE.md', path: [], value: '# b\n' }]);
});

test('two copies adding the first item to an empty list both keep theirs; clearing a list keeps one added meanwhile', () => {
  const empty = { layers: [] as { id: string }[] };
  const one = diff('c.json', empty, { layers: [{ id: 'a' }] });
  const two = diff('c.json', empty, { layers: [{ id: 'b' }] });
  const room: Files = { 'c.json': structuredClone(empty) };
  applyAll(room, [...one, ...two]);
  assert.deepEqual(room['c.json'], { layers: [{ id: 'a' }, { id: 'b' }] });
  const cleared = diff('c.json', { layers: [{ id: 'a' }] }, { layers: [] });
  const later: Files = { 'c.json': { layers: [{ id: 'a' }, { id: 'b' }] } };
  applyAll(later, cleared);
  assert.deepEqual(later['c.json'], { layers: [{ id: 'b' }] });
});
