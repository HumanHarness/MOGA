import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fitHeader } from '../studio/ui/header-fit.ts';

test('a group stays whole at the boundary and the trigger costs space only on overflow', () => {
  const groups = [
    { width: 104, priority: 3 },
    { width: 36, priority: 2 },
    { width: 36, priority: 1 },
  ];
  const modes = (room: number) => fitHeader(room, 80, 1, groups).modes;
  assert.deepEqual(modes(256), ['full', 'full', 'full']);
  // Dropping just one button would give its space to More and still leave the row too wide.
  assert.deepEqual(modes(255), ['full', 'more', 'more']);
  assert.deepEqual(modes(220), ['full', 'more', 'more']);
  assert.deepEqual(modes(219), ['more', 'more', 'more']);
  assert.deepEqual(modes(256), ['full', 'full', 'full']);
});

test('compact search before folding tools and restore it when space returns', () => {
  const groups = [
    { width: 244, compact: 36, priority: 2 },
    { width: 36, priority: 1 },
    { width: 40, priority: 3 },
  ];
  assert.deepEqual(fitHeader(192, 80, 1, groups).modes, ['compact', 'full', 'full']);
  assert.deepEqual(fitHeader(156, 80, 1, groups).modes, ['more', 'more', 'full']);
  assert.deepEqual(fitHeader(400, 80, 1, groups).modes, ['full', 'full', 'full']);
});

test('a header without actions only needs More when the inactive tabs cannot fit', () => {
  assert.equal(fitHeader(60, 90, 1, []).more, false);
  assert.deepEqual(fitHeader(106, 150, 3, []), { compact: true, hideTabs: false, more: false, modes: [] });
  assert.equal(fitHeader(105, 150, 3, []).hideTabs, true);
  assert.equal(fitHeader(106, 150, 3, [{ width: 0, priority: 1 }]).more, false);
});

test('preview reserves More and shortens its title before folding pinned tools', () => {
  const groups = [
    { width: 120, priority: 20, pinned: true },
    { width: 36, priority: 14, pinned: true },
  ];
  assert.deepEqual(fitHeader(218, 60, 1, groups, true), { compact: true, hideTabs: false, more: true, modes: ['full', 'full'] });
  assert.deepEqual(fitHeader(217, 60, 1, groups, true).modes, ['full', 'more']);
});
