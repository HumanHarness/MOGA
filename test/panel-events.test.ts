// What the Studio sends an extension's panel (studio/features/panel-events.ts): in order, one at a time, and no sample lost.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { PanelEvent } from '../core/panel-rpc.ts';
import { eventQueue } from '../studio/features/panel-events.ts';

const sample = (ms: number, first = false): PanelEvent => ({ kind: 'input', control: 'pad', first, samples: [{ ms, x: 0, y: 0, shift: false, alt: false }] });
const settled = () => new Promise((r) => setImmediate(r));

test('samples made while one event is on its way go together in the next, and the end comes after them', async () => {
  const sent: PanelEvent[] = [];
  let answer = () => {};
  const q = eventQueue((e) => (sent.push(structuredClone(e)), new Promise<void>((r) => (answer = r))));
  q.push(sample(0, true));
  await settled();
  for (const ms of [16, 32, 48]) q.push(sample(ms));
  q.push({ kind: 'end', control: 'pad' });
  assert.equal(sent.length, 1);
  answer();
  await settled();
  assert.deepEqual(sent[1]!.kind === 'input' && sent[1].samples!.map((s) => s.ms), [16, 32, 48]);
  answer();
  await settled();
  assert.equal(sent[2]!.kind, 'end');
});

test('a new gesture never joins the one before, a slider sends its latest value, and a failed send does not stop the rest', async () => {
  const sent: PanelEvent[] = [];
  const q = eventQueue(async (e) => {
    sent.push(structuredClone(e));
    throw new Error('offline');
  });
  const slide = (value: number, first = false): PanelEvent => ({ kind: 'input', control: 's', first, value, ms: value });
  q.push(sample(0, true));
  q.push(sample(0, true));
  q.push(slide(1, true));
  q.push(slide(2));
  q.push(slide(3));
  await settled();
  assert.deepEqual(
    sent.map((e) => e.kind === 'input' && [e.control, e.first, e.value]),
    [
      ['pad', true, undefined],
      ['pad', true, undefined],
      ['s', true, 1],
      ['s', false, 3],
    ],
  );
  q.push(sample(0, true));
  q.stop();
  await settled();
  assert.equal(sent.length, 4, 'nothing is sent once the panel is closed');
});
