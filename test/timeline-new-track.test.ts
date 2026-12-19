// Where a drop makes a new track on a track composition's timeline (studio/features/timeline-new-track.ts, issue 2166):
// near the line between two tracks a new track goes between them, above the top track one goes on top, and anywhere else
// the hand is on a track.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { NEW_TRACK_PX, newTrackAt, type RowSpan } from '../studio/features/timeline-new-track.ts';

// three tracks of 32 px, the middle one with two keyframe rows open under it, top first
const rows: RowSpan[] = [
  { top: 0, bottom: 32, track: true },
  { top: 32, bottom: 96, track: true },
  { top: 96, bottom: 128, track: true },
];

test('above the top track, or at its top, a new track goes on top', () => {
  assert.deepEqual(newTrackAt(rows, -20), { place: 3, line: 0 });
  assert.deepEqual(newTrackAt(rows, NEW_TRACK_PX - 1), { place: 3, line: 0 });
  assert.equal(newTrackAt(rows, NEW_TRACK_PX + 1), null);
});

test('near the line between two tracks, a new track goes between them, counted from the bottom', () => {
  assert.deepEqual(newTrackAt(rows, 32 - NEW_TRACK_PX), { place: 2, line: 32 });
  assert.deepEqual(newTrackAt(rows, 32 + NEW_TRACK_PX), { place: 2, line: 32 });
  assert.deepEqual(newTrackAt(rows, 99), { place: 1, line: 96 });
});

test('on a track, under the bottom one, or with no track, no new track', () => {
  assert.equal(newTrackAt(rows, 16), null);
  assert.equal(newTrackAt(rows, 60), null);
  assert.equal(newTrackAt(rows, 127), null);
  assert.equal(newTrackAt(rows, 200), null);
  assert.equal(newTrackAt([{ top: 0, bottom: 32, track: false }], 0), null);
});
