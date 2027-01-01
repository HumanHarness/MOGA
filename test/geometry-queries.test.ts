import assert from 'node:assert/strict';
import { test } from 'node:test';
import { geometryQueries } from '../studio/features/geometry-queries.ts';

for (const type of ['pick', 'hit', 'near', 'drawn']) {
  test(type + ' only accepts the current reply after the preceding request times out', async (t) => {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    const queue = geometryQueries<{ type: string; seq?: number; layers: string[] }>();
    const sent: number[] = [];
    const ask = () =>
      queue.ask(type, (seq) => {
        sent.push(seq);
        return true;
      });
    const first = ask();
    const second = ask();
    await Promise.resolve();
    assert.equal(sent.length, 1);
    t.mock.timers.tick(type === 'pick' ? 1500 : 3000);
    assert.equal(await first, null);
    const [prior, current] = sent;
    assert.ok(current && prior && current > prior);
    queue.receive({ type, seq: prior, layers: ['old'] });
    queue.receive({ type: 'other', seq: current, layers: ['wrong kind'] });
    queue.receive({ type, layers: ['missing id'] });
    const empty = { type, seq: current, layers: [] };
    queue.receive(empty);
    assert.equal(await second, empty);
  });
}

test('release or reload cancels queued and outstanding work only on its own stage', async () => {
  const local = geometryQueries();
  const sibling = geometryQueries();
  const sent: number[] = [];
  const ask = () =>
    local.ask('hit', (seq) => {
      sent.push(seq);
      return true;
    });
  const remote = sibling.ask('hit', () => true);
  const active = ask();
  const queued = ask();
  await Promise.resolve();
  local.reset();
  assert.equal(await active, null);
  assert.equal(await queued, null);
  assert.deepEqual(sent, [1]);
  const next = ask();
  await Promise.resolve();
  assert.deepEqual(sent, [1, 2]);
  local.receive({ type: 'hit', seq: 1 });
  const fresh = { type: 'hit', seq: 2 };
  local.receive(fresh);
  assert.equal(await next, fresh);
  const other = { type: 'hit', seq: 1 };
  sibling.receive(other);
  assert.equal(await remote, other);
});

test('a page that has detached before dispatch leaves the next measurement available', async () => {
  const queue = geometryQueries();
  assert.equal(await queue.ask('near', () => false), null);
  const active = queue.ask('drawn', () => true);
  await Promise.resolve();
  const answer = { type: 'drawn', seq: 2 };
  queue.receive(answer);
  assert.equal(await active, answer);
});

test('an ask may wait its own time, and one reset for a newer ask lets it go at once', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const queue = geometryQueries();
  const first = queue.ask('parts', () => true, 35_000);
  await Promise.resolve();
  t.mock.timers.tick(34_000);
  queue.reset();
  assert.equal(await first, null);
  const second = queue.ask('parts', () => true, 6000);
  await Promise.resolve();
  const late = { type: 'parts', seq: 1 };
  queue.receive(late);
  t.mock.timers.tick(6000);
  assert.equal(await second, null, "the first ask's answer is not taken for this one");
});
