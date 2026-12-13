import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext, Script } from 'node:vm';

const file = (path) => readFileSync(new URL(path, import.meta.url), 'utf8');
new Script(file('index.html').split('<script>')[1].split('</script>')[0]);
const { point, demo, read, frame, pose } = runInNewContext(file('model.js') + '\ngesture');
const original = JSON.stringify(demo);
const partial = {
  from: 1000,
  to: 3000,
  points: [point(1000, 'down', 0, 1), point(1100, 'move', 1, 0), point(2000, 'up', 1, 0), point(2200, 'down', 0, 0), point(2200, 'up', 0, 0)],
};
const takes = [demo, partial];
for (const ms of [0, 999.9, 3000, 3900, 4000]) assert.deepEqual(read(takes, ms), read([demo], ms));
assert.equal(read(takes, 1000).source, 1);
assert.equal(read(takes, 2999.9).source, 1);
assert.equal(read(takes, 1050).x, 0.5);
assert.equal(read(takes, 1050).y, 0.5);
assert.equal(read([demo], 1300).x, 0.54);
assert.equal(read(takes, 1999).pressed, true);
assert.equal(read(takes, 2000).pressed, false);
assert.equal(read(takes, 2199).x, 1);
assert.equal(read(takes, 2200).pressed, false);
assert.equal(read(takes, 2200).x, 0);
const edit = { from: 1200, to: 1800, points: [point(1200, 'down', 2, -3)] };
assert.equal(read([...takes, edit], 1200).y, 0);
assert.equal(read([...takes, edit], 1800).source, 1);
const state = read(takes, 1050);
const a = pose(state, 1, 5);
const b = pose(state, 0.5, 5);
assert.notEqual(a.radius, b.radius);
assert.notDeepEqual(a.bars, b.bars);
assert.deepEqual({ ...pose(state, 1, 9), petals: 5 }, { ...a });
for (let i = 24; i >= 0; --i) {
  const at24 = frame(takes, i * 4, 24);
  for (const fps of [30, 60]) assert.deepEqual(frame(takes, (i * fps) / 6, fps), at24);
  assert.deepEqual(frame(takes, i * 4, 24), at24);
}
assert.equal(JSON.stringify(demo), original);
console.log('PASS · timing, rests, release, equal timestamps, range boundaries, retained source, shared and local controls, replay at 24/30/60 fps');
