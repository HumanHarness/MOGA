import assert from 'node:assert/strict';
import { explore } from './directions.ts';

const elements = [
  { id: 'opening', start: 0, end: 20, text: 'Open' },
  { id: 'title', start: 20, end: 60, text: 'Today' },
  { id: 'closing', start: 60, end: 90, text: 'Close' },
  { id: 'credit', start: 10, end: 45, text: 'By MOGA' },
];
const p = explore('c0', { name: 'day', frames: 90, elements });
const original = p.version('original');
elements[1].text = 'external mutation';
assert.equal(original.composition.elements[1].text, 'Today');
p.edit('original', 'c0', 'title', 'Later');
const range = { start: 20, end: 60 };
const intents = ['Ask a question', 'Give a date', 'Use one word', 'Address the viewer'];
const titles = ['Ready?', 'March 2', 'Begin', 'Your day'];
const ids = ['A', 'B', 'C', 'D'];
for (const [i, id] of ids.entries()) {
  p.branch('original', 'c0', id, intents[i], i === 0 ? undefined : range);
  assert.equal(p.version(id), original);
}
range.start = 0;
for (const [i, id] of ids.entries()) {
  const { head } = p.edit(id, 'c0', 'title', titles[i]);
  p.comment(id, head, 'title', 'Review ' + id, i === 0 ? 'good' : undefined);
}
const heads = ids.map((id) => p.read(id).head);
assert.equal(new Set(heads).size, 4);
for (const [i, id] of ids.entries()) {
  const d = p.read(id);
  assert.equal(d.intent, intents[i]);
  assert.equal(d.feedback.length, 1);
  assert.equal(d.feedback[0].note, 'Review ' + id);
  assert.equal(d.feedback[0].at, heads[i]);
  const v = p.version(id);
  assert.equal(v.parent, 'c0');
  assert.equal(v.composition.elements[1].text, titles[i]);
  for (const j of [0, 2, 3]) assert.equal(v.composition.elements[j], original.composition.elements[j]);
}
assert.throws(() => {
  p.version('B').composition.elements[1].text = 'oops';
}, TypeError);
assert.throws(() => p.edit('B', 'c0', 'title', 'oops'), /stale/);
assert.throws(() => p.comment('B', heads[0], 'title', 'oops'), /version/);
for (const element of ['opening', 'closing', 'credit']) {
  assert.throws(() => p.edit('B', heads[1], element, 'oops'), /outside range/);
}
for (const start of [0, 21.5, 60, 61]) {
  assert.throws(() => p.branch('B', heads[1], 'new', 'oops', { start, end: 60 }), /outside range/);
}
const before = p.list();
p.choose('A', heads[0]);
assert.deepEqual(p.list(), before);
assert.equal(p.list().length, 5);
for (const id of ids.slice(1)) assert.equal('verdict' in p.read(id).feedback[0], false);
p.edit('A', heads[0], 'opening', 'Welcome');
assert.deepEqual(p.choices(), [{ direction: 'A', at: heads[0] }]);
p.edit('B', heads[1], 'title', 'March 3');
const old = p.read('B').feedback[0];
assert.equal(p.version('B', old.at).composition.elements[1].text, 'March 2');
p.branch('B', old.at, 'E', 'Include the year');
assert.equal(p.version('E'), p.version('B', heads[1]));
assert.deepEqual(p.read('E').feedback, []);
assert.throws(() => p.edit('E', heads[1], 'closing', 'oops'), /outside range/);
p.edit('E', heads[1], 'title', 'March 2, 2030');
assert.equal(p.version('B').composition.elements[1].text, 'March 3');
assert.equal(p.version('original').composition.elements[1].text, 'Later');
assert.equal(p.list().length, 6);
console.log('PASS independent heads, shared objects, range checks, pinned feedback, retained choices and branching again');
