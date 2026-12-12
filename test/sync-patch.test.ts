// Live sync's changes per property (core/sync-patch.ts): two copies that change different properties, or different
// elements, both keep their change; an element deleted in one drops the other's change inside it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { apply, applyAll, BORN, diff, formatFile, same, stamp, type Files } from '../core/sync-patch.ts';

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

// An element's keyframes (sync.md#keyframes): `anim` is segments with a prop and no id, addressed per prop (`@<prop>`).
const seg = (prop: string, to: number, at = 0) => ({
  prop,
  from: 0,
  to,
  at,
  dur: 1,
});
const keyed = (anim?: ReturnType<typeof seg>[]) => ({
  scenes: [
    {
      id: 's1',
      layers: [{ id: 'a', props: { x: 0 }, ...(anim ? { anim } : {}) }],
    },
  ],
});
const P = ['scenes', '#s1', 'layers', '#a', 'anim'];

test("keyframes: an edit of one value's keyframes is said for that value only", () => {
  const a = keyed([seg('x', 1), seg('opacity', 1)]);
  const b = keyed([seg('opacity', 1), seg('x', 2), seg('x', 3, 1)]); // set_param: x taken out, its new ones appended
  const changes = diff('c.json', a, b);
  assert.deepEqual(changes, [
    {
      file: 'c.json',
      path: [...P, '@x'],
      value: [seg('x', 2), seg('x', 3, 1)],
    },
    { file: 'c.json', path: P, order: ['@opacity', '@x'] },
  ]);
  const files: Files = { 'c.json': structuredClone(a) };
  applyAll(files, changes);
  assert.deepEqual(files['c.json'], b);
  // said as before, one value, to a room from before
  assert.deepEqual(diff('c.json', a, b, [], { keys: false }), [{ file: 'c.json', path: P, value: b.scenes[0]!.layers[0]!.anim }]);
});

test('keyframes: two copies keying different values of one element both keep theirs, whatever the order', () => {
  const a = keyed([seg('x', 1)]);
  const one = keyed([seg('x', 5)]);
  const two = keyed([seg('x', 1), seg('y', 7)]);
  for (const [p, q] of [
    [one, two],
    [two, one],
  ]) {
    const files: Files = { 'c.json': structuredClone(a) };
    applyAll(files, diff('c.json', a, p));
    applyAll(files, diff('c.json', a, q));
    const anim = (files['c.json'] as ReturnType<typeof keyed>).scenes[0]!.layers[0]!.anim!;
    assert.deepEqual(anim.find((g) => g.prop === 'x')?.to, 5);
    assert.deepEqual(anim.find((g) => g.prop === 'y')?.to, 7);
  }
});

test("keyframes: an element's first keyframes made on two copies at once, and its last taken away while another copy keys", () => {
  const none = keyed();
  const files: Files = { 'c.json': structuredClone(none) };
  applyAll(files, diff('c.json', none, keyed([seg('x', 1)])));
  applyAll(files, diff('c.json', none, keyed([seg('y', 2)])));
  assert.deepEqual((files['c.json'] as ReturnType<typeof keyed>).scenes[0]!.layers[0]!.anim, [seg('x', 1), seg('y', 2)]);
  // the last keyframe of x taken away (anim goes) while y was keyed: y stays
  const had = keyed([seg('x', 1)]);
  const gone = diff('c.json', had, keyed());
  assert.deepEqual(gone, [
    { file: 'c.json', path: [...P, '@x'], del: true },
    { file: 'c.json', path: P, del: true, empty: true },
  ]);
  const both: Files = { 'c.json': keyed([seg('x', 1), seg('y', 2)]) };
  applyAll(both, gone);
  assert.deepEqual((both['c.json'] as ReturnType<typeof keyed>).scenes[0]!.layers[0]!.anim, [seg('y', 2)]);
  // alone, the array goes
  const alone: Files = { 'c.json': structuredClone(had) };
  applyAll(alone, gone);
  assert.deepEqual(alone['c.json'], keyed());
});

test("keyframes: a value's keyframes set on a deleted element are dropped, never bringing it back", () => {
  const files: Files = { 'c.json': { scenes: [{ id: 's1', layers: [] }] } };
  assert.equal(apply(files, { file: 'c.json', path: [...P, '@x'], value: [seg('x', 1)] }), false);
  assert.deepEqual(files['c.json'], { scenes: [{ id: 's1', layers: [] }] });
});

test("keyframes: a value's segments not kept together are said as one value, so every copy ends the same", () => {
  const a = keyed([seg('x', 1)]);
  const b = keyed([seg('x', 1), seg('y', 2), seg('x', 3, 1)]);
  const changes = diff('c.json', a, b);
  assert.deepEqual(changes, [{ file: 'c.json', path: P, value: b.scenes[0]!.layers[0]!.anim }]);
});

test('keyframes: an object key starting with @ is a key, not a prop', () => {
  const a = { meta: { '@type': 'a' } };
  const b = { meta: { '@type': 'b' } };
  const files: Files = { 'c.json': structuredClone(a) };
  applyAll(files, diff('c.json', a, b));
  assert.deepEqual(files['c.json'], b);
});

test('an item removed and made again under its id is another item: a change made to the one before is dropped', () => {
  // the room: layer a made at revision 1
  const room: Files = { 'c.json': { layers: [] } };
  applyAll(room, stamp([{ file: 'c.json', path: ['layers', '#a'], value: { id: 'a', x: 1 } }], 1));
  const seen = structuredClone(room);
  // copy 1 removes a and makes another a (revisions 2 and 3); copy 2, not yet told, moves and then removes the first a
  const one = structuredClone(room) as { layers: { id: string; x: number }[] };
  one.layers = [];
  applyAll(room, stamp(diff('c.json', seen['c.json'], one), 2));
  const after = structuredClone(room['c.json']);
  applyAll(room, stamp(diff('c.json', after, { layers: [{ id: 'a', x: 9 }] }), 3));
  const two = diff('c.json', seen['c.json'], { layers: [{ id: 'a', x: 5 }] });
  const gone = diff('c.json', seen['c.json'], { layers: [] });
  assert.deepEqual(
    two.map((c) => ('born' in c ? c.born : undefined)),
    [1],
  );
  assert.deepEqual(applyAll(room, two), [], 'a value set on the first a does not reach the second');
  assert.deepEqual(applyAll(room, gone), [], 'removing the first a does not remove the second');
  assert.deepEqual((room['c.json'] as { layers: unknown[] }).layers, [{ id: 'a', x: 9, [BORN]: 3 }]);
  // the same change to the item it was made to applies
  const now = structuredClone(room['c.json']);
  assert.equal(applyAll(room, diff('c.json', now, { layers: [{ id: 'a', x: 7 }] })).length, 1);
});

test('birth stamps are sync’s own: never a difference, never a change, never written to a file', () => {
  const kept = { layers: [{ id: 'a', x: 1, [BORN]: 4 }] };
  const disk = { layers: [{ id: 'a', x: 1 }] };
  assert.ok(same(kept, disk));
  assert.deepEqual(diff('c.json', kept, disk), []);
  assert.equal(formatFile('c.json', kept), formatFile('c.json', disk));
  // an item made on a copy is sent without one; the room stamps it, nested items too
  const made = diff('c.json', { layers: [] }, { layers: [{ id: 'g', items: [{ id: 'h' }] }] });
  assert.deepEqual(stamp(made, 9)[0], { file: 'c.json', path: ['layers', '#g'], value: { id: 'g', items: [{ id: 'h', [BORN]: 9 }], [BORN]: 9 } });
});
