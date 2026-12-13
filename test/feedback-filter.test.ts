// The feedback panel's filters (studio/features/feedback-filter.ts, docs/decisions/feedback.md#feedback-bar).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { aboutPick, FILTERS, inFilter, listed, type Listed } from '../studio/features/feedback-filter.ts';
import { keyId } from '../studio/features/key-pick.ts';

const open: Listed = { t: 2, who: 'a', targets: [{ target: { element: 'teaser/intro' } }] };
const resolved: Listed = { t: 1, who: 'b', resolved: true };
const lapsed: Listed = { t: 3, who: 'a', lapsed: true, targets: [{ target: { element: 'teaser/gone' }, gone: true }] };
const keys: Listed = { t: 4, to: 5, who: 'b', targets: [{ target: { keys: 'teaser/hero', value: 'scale', at: [1] } }] };
const none = { elements: new Set<string>(), keys: new Set<string>() };

test('each piece of feedback is in exactly one of open, resolved and lapsed, and all holds every one', () => {
  for (const it of [open, resolved, lapsed, keys]) {
    assert.equal(FILTERS.filter((f) => f !== 'all' && inFilter(it, f)).length, 1);
    assert.ok(inFilter(it, 'all'));
  }
  assert.ok(inFilter(lapsed, 'lapsed') && !inFilter(lapsed, 'open'));
});

test('about the pick: a picked element, a picked keyframe, or a picked stretch it meets', () => {
  assert.ok(aboutPick(open, { ...none, elements: new Set(['intro']) }, 30));
  assert.ok(!aboutPick(open, { ...none, elements: new Set(['hero']) }, 30));
  // keyframes of a picked element, or the very keyframe picked (at 1 s on hero's own clock, frame 30)
  assert.ok(aboutPick(keys, { ...none, elements: new Set(['hero']) }, 30));
  assert.ok(aboutPick(keys, { ...none, keys: new Set([keyId({ element: 'hero', name: 'scale', frame: 30 })]) }, 30));
  assert.ok(!aboutPick(keys, { ...none, keys: new Set([keyId({ element: 'hero', name: 'scale', frame: 60 })]) }, 30));
  // a stretch: 4.5–6 meets 4–5, 6–7 does not
  assert.ok(aboutPick(keys, { ...none, stretch: { t: 4.5, to: 6 } }, 30));
  assert.ok(!aboutPick(keys, { ...none, stretch: { t: 6, to: 7 } }, 30));
  // a record from before names its elements
  assert.ok(aboutPick({ t: 0, names: ['intro'] }, { ...none, elements: new Set(['intro']) }, 30));
  // nothing picked: every one
  assert.ok(aboutPick(resolved, none, 30));
});

test('the list is in time order, filtered by state and by who said it', () => {
  const all = [keys, lapsed, resolved, open];
  assert.deepEqual(listed(all, { filter: 'all', fps: 30 }), [resolved, open, lapsed, keys]);
  assert.deepEqual(listed(all, { filter: 'open', fps: 30 }), [open, keys]);
  assert.deepEqual(listed(all, { filter: 'all', who: 'b', fps: 30 }), [resolved, keys]);
});
