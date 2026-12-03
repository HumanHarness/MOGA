// Feedback analytics (ops/registry/feedback-events.ts): which events a feedback operation stands for, and which words
// would go with them once the person turned that on.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { clean } from '../ops/analytics.ts';
import { feedbackEventsOf } from '../ops/registry/feedback-events.ts';

const sent: [string, Record<string, unknown>][] = [];
const words: [Record<string, unknown>, string][] = [];
function feedbackEvents(name: string, i: unknown, r: unknown, ctx: object) {
  const out = feedbackEventsOf(name, i, r, ctx);
  for (const [e, p] of out.events) sent.push([e, clean(e, p)!]);
  for (const [f, t] of out.words) words.push([f, t]);
}

test('a framed bad mark from the Studio: scope, region, counts and its id; its words only through feedbackText', () => {
  sent.length = words.length = 0;
  feedbackEvents(
    'mark_example',
    { scope: 'frame', t: 1.2, region: { x: 0, y: 0, w: 10, h: 10 }, elements: ['logo'], verdict: 'bad', note: '太花了', phrases: ['p1'] },
    { id: 'ex1' },
    { surface: 'http' },
  );
  assert.deepEqual(sent, [
    [
      'feedback_given',
      {
        kind: 'mark',
        verdict: 'bad',
        scope: 'frame',
        framed: true,
        elements: 1,
        has_text: true,
        text_chars: 3,
        scores: 0,
        phrases: 1,
        tags: 0,
        author: 'person',
        surface: 'http',
        feedback_id: 'ex1',
      },
    ],
  ]);
  assert.deepEqual(words, [[{ feedback_id: 'ex1', source: 'feedback', verdict: 'bad', scope: 'frame', framed: true }, '太花了']]);
});

test("an agent's note is counted, its words never sent", () => {
  sent.length = words.length = 0;
  feedbackEvents('add_note', { composition: 'a', t: 1, to: 3, text: 'checked' }, { id: 'n1' }, { by: { chat: 'c', message: 'm' } });
  assert.equal(sent[0][1].author, 'agent');
  assert.equal(sent[0][1].scope, 'range');
  assert.equal(sent[0][1].verdict, 'none');
  assert.equal(words.length, 0);
});

test("the person's review of a fix: rolled back with a reason, tuned, not fixed", () => {
  sent.length = words.length = 0;
  feedbackEvents('review_change', { decision: 'rollback', feedback: '节奏太慢' }, { decision: 'rolled_back', units: ['u1', 'u2'], notes: { u1: 'n9' } }, {});
  feedbackEvents('review_change', { decision: 'accept', tune: [{ unit: 'u1', path: '/x', value: 1 }] }, { units: ['u1'], answered: ['n9'] }, {});
  feedbackEvents('review_note', { composition: 'a', id: 'n9', verdict: 'not_fixed', text: '还是太慢' }, {}, {});
  assert.deepEqual(
    sent.map(([, p]) => [p.decision, p.units, p.feedback_id]),
    [
      ['rolled_back', 2, 'n9'],
      ['tuned', 1, 'n9'],
      ['not_fixed', 1, 'n9'],
    ],
  );
  assert.deepEqual(
    words.map(([f, t]) => [f.source, t]),
    [
      ['rollback', '节奏太慢'],
      ['not_fixed', '还是太慢'],
    ],
  );
});

test('an operation that is not feedback is not counted, and a missing input or result never throws', () => {
  assert.deepEqual(feedbackEventsOf('set_props', { composition: 'a' }, {}, {}), { events: [], words: [] });
  assert.doesNotThrow(() => feedbackEventsOf('review_change', null, null, {}));
});
