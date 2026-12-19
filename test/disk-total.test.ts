// The caches' total (ops/disk-budget.ts, #2105): each cache keeps its own share, or less when the caches kept before it
// already take the rest of the total, so the cheapest to make again gives back first.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { forgetHeld, GIB, KEEP_ORDER, MIB, noteHeld, within } from '../ops/disk-budget.ts';

test('a cache keeps its own share while the total has room', () => {
  forgetHeld();
  assert.equal(within('/p/out', 'covers', 2 * GIB, 40 * GIB), 2 * GIB);
});

test('the caches kept first take their room, and the last lets go first, never under its floor', () => {
  forgetHeld();
  noteHeld('/p/out', 'footage', 30 * GIB);
  noteHeld('/p/out', 'baked', 2 * GIB);
  noteHeld('/p/out', 'pages', 1 * GIB);
  // frames: what the total leaves after footage, baked and pages
  assert.equal(within('/p/out', 'frames', 16 * GIB, 40 * GIB), 7 * GIB);
  noteHeld('/p/out', 'frames', 7 * GIB);
  // covers come last: nothing is left, so the floor
  assert.equal(within('/p/out', 'covers', 2 * GIB, 40 * GIB), 256 * MIB);
  // footage comes first: only its own share or the total bounds it
  assert.equal(within('/p/out', 'footage', 64 * GIB, 40 * GIB), 40 * GIB);
  // another project's caches are its own
  assert.equal(within('/q/out', 'covers', 2 * GIB, 40 * GIB), 2 * GIB);
});

test('a floor never raises a cache past its own share', () => {
  forgetHeld();
  noteHeld('/p/out', 'footage', 50 * GIB);
  assert.equal(within('/p/out', 'covers', 100 * MIB, 40 * GIB), 100 * MIB);
});

test('the order keeps what is dearest to make again and what playback reads first', () => {
  assert.deepEqual(KEEP_ORDER, ['footage', 'baked', 'pages', 'frames', 'covers', 'strips']);
});
