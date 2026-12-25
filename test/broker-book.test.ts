// SEED=2102 STEPS=400 node scripts/tests.ts fast test/broker-book.test.ts
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Book } from '../ops/broker/book.ts';
import { fromClient, type FromBroker, type Hello } from '../ops/broker/messages.ts';
import { OPS, shrink, steps, walk } from './monkey/broker-book.ts';
import { seeded } from './monkey/broker.ts';

const seed = Number(process.env.SEED ?? 2102);
const count = Number(process.env.STEPS ?? 200);

test(`the broker's book lends no more than there is, and serves whoever waits, seed ${seed}`, () => {
  const seen = new Set<string>();
  for (let i = 0; i < 400; i++) {
    const walkOf = steps(seeded(seed + i), count);
    for (const [op] of walkOf) seen.add(op);
    const broke = walk(walkOf);
    if (!broke) continue;
    const short = shrink(walkOf.slice(0, broke.at + 1), broke.rule);
    assert.fail(`SEED=${seed + i} STEPS=${count} breaks ${broke.rule} at step ${broke.at}: ${JSON.stringify(short)}`);
  }
  assert.equal(seen.size, OPS.length);
});

const hello = (pid: number, over: Partial<Hello> = {}): Hello => ({ op: 'hello', speaks: [1, 1], pid, role: 'node', least: 0, most: 100, holds: {}, ...over });
function booked(before = new Map<number, number>()) {
  const out: [number, FromBroker][] = [];
  const book = new Book({ term: 1, speaks: [1, 1], budget: () => 100, windowFree: 30, patience: 10 }, before, (link, m) => void out.push([link, m]));
  return { book, said: () => out.splice(0).map(([link, m]) => [link, m.op, 'mib' in m ? m.mib : undefined]) };
}

test('what is least pressing is asked back first, and lent only once it is given', () => {
  const { book, said } = booked();
  book.said(1, hello(11, { holds: { later: 40 } }), 0);
  book.said(2, hello(12, { holds: { upkeep: 20, asked: 40 } }), 0);
  said();
  book.said(3, hello(13), 0);
  book.said(3, { op: 'ask', id: 1, class: 'now', mib: 30 }, 0);
  assert.deepEqual(said().slice(1), [
    [2, 'give', 20],
    [1, 'give', 10],
    [3, 'wait', undefined],
  ]);
  book.said(2, { op: 'back', class: 'upkeep', mib: 20 }, 1);
  assert.deepEqual(said(), []);
  book.said(1, { op: 'back', class: 'later', mib: 10 }, 1);
  assert.deepEqual(said(), [[3, 'lent', 30]]);
});

test('nobody less pressing goes past one that waits, and one that does not give is not waited for alone', () => {
  const { book, said } = booked();
  book.said(1, hello(11, { holds: { later: 50 } }), 0);
  book.said(2, hello(12, { holds: { later: 45 } }), 0);
  book.said(3, hello(13), 0);
  said();
  book.said(3, { op: 'ask', id: 1, class: 'asked', mib: 20 }, 0);
  assert.deepEqual(said(), [
    [1, 'give', 15],
    [3, 'wait', undefined],
  ]);
  book.said(2, { op: 'ask', id: 2, class: 'later', mib: 1 }, 5);
  assert.deepEqual(said(), [[2, 'wait', undefined]]);
  // past its time, what is asked back is asked again
  book.lend(11);
  assert.deepEqual(said(), [[1, 'give', 15]]);
});

test('one that takes less gets what there is once nobody gives back more', () => {
  const { book, said } = booked();
  book.said(1, hello(11, { holds: { later: 30, asked: 50 } }), 0);
  book.said(3, hello(13), 0);
  said();
  book.said(3, { op: 'ask', id: 1, class: 'asked', mib: 90, least: 10 }, 0);
  assert.deepEqual(said(), [
    [1, 'give', 30],
    [3, 'wait', undefined],
  ]);
  book.said(1, { op: 'back', class: 'later', mib: 20 }, 1);
  assert.deepEqual(said(), []);
  // the rest is in use again
  book.said(1, { op: 'moved', from: 'later', to: 'asked', mib: 10 }, 2);
  assert.deepEqual(said(), [[3, 'lent', 40]]);
  // and one that never answers is not waited for beyond its time
  const slow = booked();
  slow.book.said(1, hello(11, { holds: { later: 60 } }), 0);
  slow.book.said(3, hello(13), 0);
  slow.book.said(3, { op: 'ask', id: 1, class: 'asked', mib: 90, least: 10 }, 0);
  slow.said();
  slow.book.lend(11);
  assert.deepEqual(slow.said(), [
    [1, 'give', 50],
    [3, 'lent', 40],
  ]);
});

test("the window's own share is not counted, and a new broker lends once it heard of everyone", () => {
  const { book, said } = booked(new Map([[11, 60]]));
  book.said(2, hello(12, { role: 'window', holds: { later: 50 } }), 0);
  book.said(2, { op: 'ask', id: 1, class: 'later', mib: 20 }, 0);
  assert.deepEqual(said(), [
    [2, 'welcome', undefined],
    [2, 'wait', undefined],
  ]);
  assert.equal(book.total(), 80);
  book.grace(1);
  assert.deepEqual(said(), [[2, 'lent', 20]]);
  // gone, with no word: its file is no longer there
  book.files(new Map(), 2);
  assert.equal(book.total(), 40);
});

test('those that know only the files are asked for room by what is more pressing than what they keep for later', () => {
  const { book } = booked(new Map([[21, 100]]));
  book.said(1, hello(11), 0);
  book.grace(1);
  book.said(1, { op: 'ask', id: 1, class: 'later', mib: 20 }, 1);
  assert.equal(book.short(), false);
  book.said(1, { op: 'ask', id: 2, class: 'asked', mib: 20 }, 1);
  assert.equal(book.short(), true);
  // everyone who could give is connected, and is asked by the broker itself
  book.said(2, hello(21, { holds: { later: 100 } }), 2);
  assert.equal(book.short(), false);
});

test('what the budget keeps for the window is not asked back: it would be no room for others', () => {
  const { book, said } = booked();
  book.said(1, hello(11, { role: 'window', holds: { now: 10, later: 60 } }), 0);
  book.said(2, hello(12, { holds: { asked: 60 } }), 0);
  book.said(3, hello(13), 0);
  said();
  // 40 of the window's 70 count
  book.said(3, { op: 'ask', id: 1, class: 'now', mib: 100, least: 1 }, 0);
  assert.deepEqual(said()[0], [1, 'give', 40]);
});

test('what is no message of the protocol is not taken for one', () => {
  for (const bad of [
    '',
    'null',
    '[]',
    '{"op":"ask","id":1,"class":"now","mib":-1}',
    '{"op":"ask","id":1,"class":"mine","mib":1}',
    '{"op":"ask","id":1,"class":"now","mib":1e99}',
    '{"op":"hello","speaks":[1],"pid":1,"role":"node","least":0,"most":0,"holds":{}}',
    '{"op":"hello","speaks":[1,1],"pid":1,"role":"node","least":0,"most":0,"holds":{"now":"all"}}',
    '{"op":"else"}',
  ])
    assert.equal(fromClient(bad), undefined, bad);
  assert.ok(fromClient('{"op":"ask","id":1,"class":"now","mib":1,"newer":true}'));
});
