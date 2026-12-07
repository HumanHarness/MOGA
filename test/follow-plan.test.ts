// Follow mode's rules: what the preview follows, how long it stays, and when the person takes over.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Dwell, following, nextTarget, takenOver, targetOf, type Target } from '../studio/features/follow-plan.ts';

const at = (composition: string, t?: number): Target => ({ composition, elements: [], ...(t === undefined ? {} : { t }), edit: false, play: false });
const agent = (state: 'looking' | 'editing' | 'here' | 'away', where?: { composition?: string; elements?: string[]; t?: number }) =>
  ({ kind: 'agent', state, ...(where ? { where } : {}) }) as const;

test('a participant is followed where they are; an agent naming only a composition (a lint, a read) or one away is not', () => {
  assert.deepEqual(targetOf(agent('looking', { composition: 'teaser', elements: ['cta'], t: 6.2 })), {
    composition: 'teaser',
    elements: ['cta'],
    t: 6.2,
    edit: false,
    play: true,
  });
  assert.equal(targetOf(agent('looking', { composition: 'teaser' })), null);
  assert.equal(targetOf(agent('away', { composition: 'teaser', elements: ['cta'] })), null);
  assert.equal(targetOf(agent('looking')), null);
  // a person's window: followed to the tab they switched to, paused where they stopped
  assert.deepEqual(targetOf({ kind: 'person', state: 'here', where: { composition: 'intro', t: 2 } }), {
    composition: 'intro',
    elements: [],
    t: 2,
    edit: false,
    play: false,
  });
});

test("an agent's change is followed once its call answers, as a change; anything else at once", () => {
  const where = { composition: 'teaser', elements: ['logo'] };
  const editing = nextTarget(agent('editing', where), null);
  assert.equal(editing.show, null);
  const landed = nextTarget(agent('looking', where), editing.waiting);
  assert.deepEqual(landed, { show: { composition: 'teaser', elements: ['logo'], edit: true, play: true }, waiting: null });
  // a look somewhere else after it: shown at once, not as a change
  assert.deepEqual(nextTarget(agent('looking', { composition: 'teaser', elements: ['cta'] }), null).show?.edit, false);
  // a change somewhere, then a look elsewhere (the change's call never said it answered here): the look, not the change
  const other = nextTarget(agent('looking', { composition: 'intro', elements: ['x'] }), editing.waiting);
  assert.equal(other.show?.composition, 'intro');
  assert.equal(other.show?.edit, false);
});

test('a target shows at once, then none sooner than the dwell; the latest that came during it shows after it', () => {
  const d = new Dwell(1500);
  assert.deepEqual(d.push(at('a'), 0), at('a'));
  // two more during the dwell: the first is skipped, the second waits
  assert.equal(d.push(at('b'), 300), null);
  assert.equal(d.push(at('c'), 900), null);
  assert.equal(d.dueAt(), 1500);
  assert.equal(d.take(1400), null);
  assert.deepEqual(d.take(1500), at('c'));
  assert.equal(d.dueAt(), null);
  // a target after the dwell shows at once
  assert.deepEqual(d.push(at('d'), 3100), at('d'));
  // cleared (paused, the turn ended): what waited is dropped
  assert.equal(d.push(at('e'), 3200), null);
  d.clear();
  assert.equal(d.take(5000), null);
});

test('the person takes over with a pick, a scrub, a tab or play while a reply runs; the end of playback is not a press', () => {
  for (const kind of ['pick', 'tab', 'scrub', 'play', 'stop'] as const) assert.equal(takenOver({ kind, byFollow: false, running: true }), true);
  assert.equal(takenOver({ kind: 'pick', byFollow: true, running: true }), false);
  assert.equal(takenOver({ kind: 'pick', byFollow: false, running: false }), false);
  assert.equal(takenOver({ kind: 'stop', byFollow: false, running: true, atEnd: true }), false);
  assert.equal(following({ on: true, paused: false, previewShown: true }), true);
  assert.equal(following({ on: true, paused: true, previewShown: true }), false);
  assert.equal(following({ on: true, paused: false, previewShown: false }), false);
  assert.equal(following({ on: false, paused: false, previewShown: true }), false);
});
