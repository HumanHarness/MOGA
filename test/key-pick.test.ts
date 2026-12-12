// Keyframes picked on the timeline's keyframe rows (studio/features/key-pick.ts): what a press picks, where a move
// leaves them, and how far a drag may take them.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { clampMove, keyId, keysInput, pickedAfter, pressed } from '../studio/features/key-pick.ts';

const a = keyId({ element: 'intro', name: 'scale', frame: 6 });
const b = keyId({ element: 'intro', name: 'opacity', frame: 0 });
const c = keyId({ element: 'card', name: 'x', frame: -3 });

test('a press picks one alone; Shift, ⌘ or Ctrl adds it or takes it out; one already picked keeps the others', () => {
  assert.deepEqual([...pressed(new Set([b]), a, false)], [a]);
  assert.deepEqual([...pressed(new Set([b]), a, true)].sort(), [a, b].sort());
  assert.deepEqual([...pressed(new Set([a, b]), a, true)], [b]);
  assert.deepEqual([...pressed(new Set([a, b]), a, false)].sort(), [a, b].sort());
});

test('moved, they stay picked where they landed; the ops take them in seconds from the element start', () => {
  assert.deepEqual(
    [...pickedAfter(new Set([a, b]), 3)].sort(),
    [keyId({ element: 'intro', name: 'scale', frame: 9 }), keyId({ element: 'intro', name: 'opacity', frame: 3 })].sort(),
  );
  assert.deepEqual(keysInput(new Set([a]), 30), [{ element: 'intro', value: 'scale', t: 0.2 }]);
});

test('a drag never takes them earlier than the element start; one already before it moves only later', () => {
  assert.equal(clampMove(new Set([a]), -10), -6);
  assert.equal(clampMove(new Set([a, b]), -2), 0);
  assert.equal(clampMove(new Set([a]), 4), 4);
  assert.equal(clampMove(new Set([c]), -1), 0);
  assert.equal(clampMove(new Set([c]), 2), 2);
});
