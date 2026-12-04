// How the person spent their time (ops/activity.ts): editing and conversing kept as stretches, read back a day per
// square with the usage ledger's tokens, the week against the last, the streak, and the greeting those numbers pick.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { registry } from '../ops/registry.ts';
import { createContext } from '../ops/context.ts';
import { activityReport, greetingFor } from '../ops/activity.ts';
import { readActivity, recordActivity, recordUsage } from '../ops/usage.ts';
import { tmpProject } from './helpers.ts';

process.env.MOGA_HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-home-'));
const ctx = createContext(tmpProject());
const reset = () => {
  for (const f of ['activity.jsonl', 'usage.jsonl']) fs.rmSync(path.join(process.env.MOGA_HOME!, f), { force: true });
};
// a Wednesday afternoon
const NOW = new Date(2026, 11, 2, 15, 0);
const daysAgo = (k: number, h = 14) => new Date(NOW.getFullYear(), NOW.getMonth(), NOW.getDate() - k, h).toISOString();
const usage = (at: string, tokens: number) =>
  recordUsage({
    at,
    provider: 'opencode-go',
    model: 'deepseek-v4.1-flash',
    input: tokens,
    output: 0,
    cacheRead: 0,
    cacheWrite: 0,
    engine: 'api',
    purpose: 'chat',
    billing: 'subscription',
  });

test('nothing yet: empty squares from a Monday to today, and the first greeting', () => {
  reset();
  const r = activityReport({ weeks: 4, now: NOW });
  assert.equal(new Date(r.days[0]!.date + 'T00:00').getDay(), 1);
  assert.equal(r.days.at(-1)!.date, '2026-12-02');
  assert.equal(r.days.length, 3 * 7 + 3);
  assert.equal(r.streak, 0);
  assert.deepEqual(r.greeting, { key: 'first' });
});

test('editing (from the app) and conversing (each turn) add up by day, with the tokens of that day', async () => {
  reset();
  assert.deepEqual(await registry.run('record_activity', { seconds: 600, project: 'Promo' }, ctx), { recorded: true });
  recordActivity({ kind: 'chat', seconds: 90.4, project: 'Promo' });
  // nothing, and a stretch too long to be one sitting, are kept to what makes sense
  assert.deepEqual(recordActivity({ kind: 'edit', seconds: 0 }), { recorded: false });
  recordActivity({ kind: 'edit', seconds: 50000, at: new Date(Date.now() - 86400e3).toISOString() });
  assert.equal(readActivity().at(-1)!.seconds, 4 * 3600);
  usage(new Date().toISOString(), 1200);
  const r = (await registry.run('activity', { weeks: 2 }, ctx)) as ReturnType<typeof activityReport>;
  const today = r.days.at(-1)!;
  assert.deepEqual([today.edit, today.chat, today.tokens], [600, 90, 1200]);
  assert.equal(r.topProject, 'Promo');
  assert.equal(r.streak, 2);
});

test('the streak counts back from today, or from yesterday while today is empty', () => {
  reset();
  for (const k of [1, 2, 3, 5]) recordActivity({ kind: 'edit', seconds: 1800, at: daysAgo(k) });
  assert.equal(activityReport({ now: NOW }).streak, 3);
  recordActivity({ kind: 'edit', seconds: 30, at: daysAgo(0) });
  // half a minute is not a day's work
  assert.equal(activityReport({ now: NOW }).streak, 3);
  recordActivity({ kind: 'chat', seconds: 300, at: daysAgo(0) });
  assert.equal(activityReport({ now: NOW }).streak, 4);
});

test('the greeting says what the numbers say', () => {
  reset();
  // last seen ten days ago
  recordActivity({ kind: 'edit', seconds: 3600, at: daysAgo(10) });
  assert.deepEqual(activityReport({ now: NOW }).greeting, { key: 'away', n: 10 });
  // a heavy week of tokens against a light one
  usage(daysAgo(1), 2_000_000);
  usage(daysAgo(9), 100_000);
  assert.equal(activityReport({ now: NOW }).greeting.key, 'tokens');
  // at it after eleven at night
  assert.equal(activityReport({ now: new Date(2026, 11, 2, 23, 30) }).greeting.key, 'tokens');
  usage(daysAgo(0, 22), 10);
  assert.equal(activityReport({ now: new Date(2026, 11, 2, 23, 30) }).greeting.key, 'late');

  const base = { days: [], week: { edit: 0, chat: 0, tokens: 0, days: 0 }, lastWeek: { edit: 0, chat: 0, tokens: 0, days: 0 }, streak: 0, topProject: null };
  const on = { ...base, lastActive: '2026-12-01' };
  assert.deepEqual(greetingFor({ ...on, week: { edit: 4 * 3600, chat: 1800, tokens: 0, days: 3 } }, NOW), { key: 'busy' });
  assert.equal(greetingFor({ ...on, week: { edit: 600, chat: 0, tokens: 0, days: 5 } }, NOW).key, 'busy');
  assert.deepEqual(greetingFor({ ...on, streak: 3, week: { edit: 3600, chat: 0, tokens: 0, days: 3 } }, NOW), { key: 'streak', n: 3 });
  assert.equal(
    greetingFor({ ...on, week: { edit: 600, chat: 0, tokens: 0, days: 1 }, lastWeek: { edit: 7200, chat: 0, tokens: 0, days: 3 } }, NOW).key,
    'quiet',
  );
  assert.equal(greetingFor(on, NOW).key, 'afternoon');
  assert.equal(greetingFor(on, new Date(2026, 11, 2, 9)).key, 'morning');
  assert.equal(greetingFor(on, new Date(2026, 11, 2, 20)).key, 'evening');
});
