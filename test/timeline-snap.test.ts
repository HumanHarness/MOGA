// Snapping on the timeline panel (studio/features/timeline-snap.ts): what a drag snaps to, and by how much picked
// keyframes moved together land.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { snapBy, snapMoments, snapNear } from '../studio/features/timeline-snap.ts';

const clips = [
  { element: 'a', start: 0.5, end: 2.2 },
  { element: 'b', start: 1.4, end: 3 },
];

test('the moments: the playhead, clip edges (not the dragged clip), keyframes and whole seconds, one per frame', () => {
  assert.deepEqual(snapMoments({ length: 3, fps: 10, playhead: 1.7, clips, keys: [2.5, 2.52] }), [0, 0.5, 1, 1.4, 1.7, 2, 2.2, 2.5, 3]);
  assert.deepEqual(snapMoments({ length: 3, fps: 10, clips, skipClip: 'a', keys: [] }), [0, 1, 1.4, 2, 3]);
});

test('a moment snaps to the nearest within reach, else to none', () => {
  const ms = [0, 1, 1.4, 2];
  assert.equal(snapNear(1.33, ms, 0.1), 1.4);
  assert.equal(snapNear(1.2, ms, 0.1), null);
  assert.equal(snapNear(0.97, ms, 0.1), 1);
});

test('picked keyframes moved together land where the nearest of them snaps', () => {
  // at 0.3 s and 0.8 s, dragged 6 frames (at 30 fps): 0.5 and 1.0; 1.0 is a whole second, already there
  assert.deepEqual(snapBy([0.3, 0.8], 6, 30, [0, 1, 2], 0.1), { by: 6, at: 1 });
  // dragged 5 frames: 0.4667 and 0.9667; 1.0 is nearest, one frame on
  assert.deepEqual(snapBy([0.3, 0.8], 5, 30, [0, 1, 2], 0.1), { by: 6, at: 1 });
  assert.deepEqual(snapBy([0.3], 5, 30, [2], 0.1), { by: 5, at: null });
});

test('a dragged clip stops against the clip it runs into, and never covers one', async () => {
  const { stopAtNeighbours } = await import('../studio/features/timeline-snap.ts');
  const others = [
    { start: 0, end: 3 },
    { start: 5, end: 8 },
  ];
  assert.equal(stopAtNeighbours(3.2, 1, others, 10), 3.2, 'a free spot: where it is wanted');
  assert.equal(stopAtNeighbours(4.5, 1, others, 10), 4, 'run into the clip after: its end at that clip start');
  assert.equal(stopAtNeighbours(2.6, 1, others, 10), 3, 'run into the clip before: its start at that clip end');
  assert.equal(stopAtNeighbours(5.8, 1, others, 10), 4, 'dragged deep into a clip: the nearer gap edge');
  assert.equal(stopAtNeighbours(7.5, 1, others, 10), 8);
  assert.equal(stopAtNeighbours(2, 3, others, 10), null, 'no gap near enough holds it: it stays');
  assert.equal(stopAtNeighbours(-1, 1, [], 10), 0, 'never before 0');
});
