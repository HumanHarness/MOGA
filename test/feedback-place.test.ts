// Where feedback is now (docs/decisions/feedback.md §3, §5, §6, §12): its time follows the target it was said about and
// stays put when that one is gone; a target of another kind is gone; one an edit removed and that is back is rebuilt;
// with every target gone it has lapsed; past the composition's end or its clip it is outside.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { placeFeedback, type ElementNow, type World } from '../core/feedback-place.ts';
import type { Target } from '../core/feedback-targets.ts';
import { registry } from '../ops/registry.ts';
import { createContext } from '../ops/context.ts';
import { jsonProject } from './helpers.ts';

const el = ({ keys = {}, ...o }: Partial<Omit<ElementNow, 'keys'>> & { keys?: Record<string, number[]> } = {}): ElementNow => ({
  kind: 'text',
  start: 1,
  end: 5,
  clockStart: 1,
  ...o,
  keys: (v) => keys[v] ?? [],
});
const world = (els: Record<string, ElementNow>, o: Partial<World> = {}): World => ({
  home: true,
  duration: 10,
  near: 1 / 60,
  element: (id) => els[id],
  ...o,
});
const was = { t: 2.5 };

test('an element’s feedback is at its offset on the element’s own clock, and moves with it', () => {
  const s = { targets: [{ element: 'f/hero' }], time: { from: 0, offset: 0.5, length: 1 } };
  assert.deepEqual(placeFeedback(s, was, world({ hero: el({ clockStart: 1 }) })), {
    t: 1.5,
    to: 2.5,
    targets: [{ target: { element: 'f/hero' } }],
    lapsed: false,
  });
  assert.equal(placeFeedback(s, was, world({ hero: el({ start: 3, end: 7, clockStart: 3 }) })).t, 3.5);
});

test('keyframes’ feedback spans them where they are; moved away, it falls back to the value and stays put', () => {
  const g: Target = { keys: 'f/hero', value: 'x', at: [0.5, 1.5] };
  const s = { targets: [g], time: { from: 0 } };
  const p = placeFeedback(s, was, world({ hero: el({ keys: { x: [0, 0.5, 1.5] } }) }));
  assert.deepEqual([p.t, p.to], [1.5, 2.5]);
  const q = placeFeedback(s, was, world({ hero: el({ keys: { x: [0, 2] } }) }));
  assert.deepEqual(q.targets, [{ target: g, fellBack: true }]);
  assert.equal(q.t, 2.5);
  assert.equal(q.lapsed, false, 'the element is there: the value is still what it is about');
});

test('with the target it follows gone, it stays where it was even though another target is there', () => {
  const s = { targets: [{ element: 'f/hero' }, { element: 'f/card' }], time: { from: 0, offset: 0 } };
  const p = placeFeedback(s, was, world({ card: el({ clockStart: 4 }) }));
  assert.equal(p.t, 2.5);
  assert.deepEqual(
    p.targets.map((x) => !!x.gone),
    [true, false],
  );
  assert.equal(p.lapsed, false);
});

test('with every target gone it has lapsed; a region does not hold it; resolved feedback never lapses', () => {
  const s = { targets: [{ element: 'f/hero' }, { region: { x: 0, y: 0, w: 1, h: 1 } }], time: { from: 0 } };
  assert.equal(placeFeedback(s, was, world({})).lapsed, true);
  assert.equal(placeFeedback({ ...s, status: 'resolved' as const }, was, world({})).lapsed, false);
  assert.equal(placeFeedback({ targets: [{ region: { x: 0, y: 0, w: 1, h: 1 } }], time: { clock: { t: 1 } } }, was, world({})).lapsed, false);
});

test('an element of another kind at the path is not it; one an edit removed and that is back is rebuilt', () => {
  const s = (g: Target) => ({ targets: [g], time: { from: 0, offset: 0 } });
  assert.equal(placeFeedback(s({ element: 'f/hero', kind: 'text' }), was, world({ hero: el({ kind: 'video' }) })).lapsed, true);
  const back = placeFeedback(s({ element: 'f/hero', kind: 'text', removed: true }), was, world({ hero: el() }));
  assert.deepEqual(back.targets, [{ target: { element: 'f/hero', kind: 'text', removed: true }, rebuilt: true }]);
  assert.equal(back.lapsed, false);
});

test('the home gone: lapsed, at the time it had', () => {
  const p = placeFeedback({ targets: [], time: { clock: { t: 3, to: 4 } } }, was, world({}, { home: false }));
  assert.equal(p.lapsed, true);
});

test('past the home’s end, or outside the clip it follows, it is outside', () => {
  assert.equal(placeFeedback({ targets: [], time: { clock: { t: 12 } } }, was, world({})).outside, 'end');
  const s = { targets: [{ element: 'f/hero' }], time: { from: 0, offset: 0.2 } };
  assert.equal(placeFeedback(s, was, world({ hero: el({ start: 2, clockStart: 1 }) })).outside, 'clip', 'its head was trimmed past it');
  assert.equal(placeFeedback(s, was, world({ hero: el() })).outside, undefined);
});

const ctx = createContext(jsonProject());
const run = (name: string, input: Record<string, unknown>): Promise<any> => registry.run(name, input, ctx);
const listed = async (id: string) => (await run('list_notes', { composition: 'teaser' })).find((n: any) => n.id === id);

test('in a project: listed feedback is placed; it moves with its element, lapses when it is deleted, and comes back on undo', async () => {
  const n = await run('add_note', { composition: 'teaser', t: 9.2, element: 'logo', text: 'logo 太小' });
  assert.equal(n.targets[0].kind !== undefined, true, 'what it is, kept for later');
  assert.equal((await listed(n.id)).placed.t, 9.2);
  await run('delete_elements', { composition: 'teaser', elements: ['logo'] });
  assert.equal((await listed(n.id)).placed.lapsed, true);
  await run('undo', {});
  const back = await listed(n.id);
  assert.equal(back.placed.lapsed, false);
  assert.equal(back.placed.t, 9.2);
});
