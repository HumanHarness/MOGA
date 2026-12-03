// A model its service refuses for now: a rate limit or a used-up quota is read from the answer, said as one, not waited
// out when the wait is long, and kept for the model picker until the model answers again.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { apiTurn, RETRY } from '../agent/api-chat.ts';
import { clearLimit, failure, LimitError, limitOf, noteLimit, RATE_HOLD, readLimit } from '../agent/limits.ts';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { ENGINE_OPERATIONS } from '../ops/registry/engines.ts';
import { noteSent, resetSent, sendWait, THROTTLE } from '../studio/features/send-throttle.ts';

const h = (o: Record<string, string> = {}) => new Headers(o);
const NOW = Date.parse('2026-12-03T21:00:00Z');

test('a 429 is a rate limit, until Retry-After or a reset header says', () => {
  assert.deepEqual(readLimit(429, h({ 'retry-after': '30' }), {}, NOW), { kind: 'rate', until: NOW + 30_000 });
  assert.deepEqual(readLimit(429, h({ 'retry-after': 'Thu, 03 Dec 2026 21:05:00 GMT' }), {}, NOW), { kind: 'rate', until: NOW + 300_000 });
  // OpenRouter: epoch milliseconds; OpenAI: a Go duration
  assert.equal(readLimit(429, h({ 'x-ratelimit-reset': String(NOW + 9000) }), {}, NOW)?.until, NOW + 9000);
  assert.equal(readLimit(429, h({ 'x-ratelimit-reset-requests': '1m30s' }), {}, NOW)?.until, NOW + 90_000);
  // Gemini: the error's RetryInfo
  assert.equal(readLimit(429, h(), { error: { details: [{ retryDelay: '12s' }] } }, NOW)?.until, NOW + 12_000);
  assert.deepEqual(readLimit(429, h(), { error: { message: 'Rate limit exceeded' } }, NOW), { kind: 'rate', detail: 'Rate limit exceeded' });
});

test('a used-up quota or balance is a quota, whatever its status', () => {
  assert.equal(readLimit(402, h(), { error: { message: 'Insufficient Balance' } }, NOW)?.kind, 'quota');
  assert.equal(readLimit(429, h(), { error: { code: 'insufficient_quota', message: 'You exceeded your current quota' } }, NOW)?.kind, 'quota');
  assert.equal(readLimit(429, h(), { error: { status: 'RESOURCE_EXHAUSTED', message: 'Quota exceeded' } }, NOW)?.kind, 'quota');
  assert.equal(
    readLimit(429, h(), { error: { message: 'weekly limit reached', resetsAt: '2026-12-07T00:00:00Z' } }, NOW)?.until,
    Date.parse('2026-12-07T00:00:00Z'),
  );
  // anything else is not a limit
  assert.equal(readLimit(401, h(), { error: { message: 'Invalid key' } }, NOW), null);
  assert.equal(readLimit(500, h(), {}, NOW), null);
});

test('a limit holds until its time, a minute without one, a quota until the model answers again', () => {
  noteLimit({ kind: 'rate', provider: 'p', model: 'a', until: NOW + 5000 }, NOW);
  assert.equal(limitOf('p', 'a', NOW + 4999)?.kind, 'rate');
  assert.equal(limitOf('p', 'a', NOW + 5000), undefined);
  noteLimit({ kind: 'rate', provider: 'p', model: 'b' }, NOW);
  assert.ok(limitOf('p', 'b', NOW + RATE_HOLD - 1));
  assert.equal(limitOf('p', 'b', NOW + RATE_HOLD), undefined);
  noteLimit({ kind: 'quota', provider: 'p', model: 'c' }, NOW);
  assert.ok(limitOf('p', 'c', NOW + 86_400_000));
  clearLimit('p', 'c');
  assert.equal(limitOf('p', 'c'), undefined);
  const f = failure(new LimitError({ kind: 'quota', provider: 'p', model: 'c', detail: 'Insufficient Balance' }));
  assert.equal(f.limit?.kind, 'quota');
  assert.match(f.error!, /c has used up its quota on p: Insufficient Balance/);
  assert.deepEqual(failure(new Error('boom')), { error: 'boom' });
});

const tools = { list: async () => [], call: async () => ({ ok: true, text: 'ok' }), close() {} };
const turn = { system: '', prompt: 'hi', conversation: 'c1', projectDir: '', repo: '' };

test('a used-up quota or a long wait ends the turn at once and marks the model; an answer clears it', async (t) => {
  const was = RETRY.ms;
  RETRY.ms = 1;
  t.after(() => (RETRY.ms = was));
  let calls = 0;
  t.mock.method(globalThis, 'fetch', async () => {
    calls++;
    return Response.json({ error: { code: 'insufficient_quota', message: 'You exceeded your current quota' } }, { status: 429 });
  });
  const api = { url: 'https://x', key: 'k', model: 'q-model', provider: 'quota-test' };
  const e = await apiTurn(api, tools, turn, () => {}).catch((x) => x);
  assert.ok(e instanceof LimitError);
  assert.equal(e.limit.kind, 'quota');
  assert.equal(calls, 1);
  assert.equal(limitOf('quota-test', 'q-model')?.kind, 'quota');

  calls = 0;
  t.mock.method(globalThis, 'fetch', async () => {
    calls++;
    return Response.json({ error: { message: 'slow down' } }, { status: 429, headers: { 'retry-after': '600' } });
  });
  const long = await apiTurn({ ...api, model: 'r-model' }, tools, turn, () => {}).catch((x) => x);
  assert.equal(calls, 1);
  assert.equal(long.limit.kind, 'rate');
  assert.ok(long.limit.until > Date.now() + 500_000);

  t.mock.method(globalThis, 'fetch', async () => Response.json({ model: 'q-model', choices: [{ message: { role: 'assistant', content: 'back' } }] }));
  assert.equal((await apiTurn(api, tools, turn, () => {})).text, 'back');
  assert.equal(limitOf('quota-test', 'q-model'), undefined);
});

test('list_agent_models marks a model its service refuses for now', async (t) => {
  const env = { ...process.env };
  process.env.MOGA_HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-limits-'));
  process.env.OPENROUTER_API_KEY = 'k';
  t.after(() => (process.env = env));
  t.mock.method(globalThis, 'fetch', async () => Response.json({ data: [{ id: 'free/one' }, { id: 'free/two' }] }));
  noteLimit({ kind: 'rate', provider: 'openrouter', model: 'free/one', until: Date.now() + 60_000 });
  t.after(() => clearLimit('openrouter', 'free/one'));
  const op = ENGINE_OPERATIONS.find((o) => o.name === 'list_agent_models')!;
  const r = (await op.run({} as never, { engine: 'api' })) as { groups: { provider: string; models: { id: string; limit?: unknown }[] }[] };
  const g = r.groups.find((x) => x.provider === 'openrouter')!;
  const one = g.models.find((m) => m.id === 'free/one')!;
  assert.equal((one.limit as { kind?: string } | undefined)?.kind, 'rate');
  assert.equal(g.models.find((m) => m.id === 'free/two')?.limit, undefined);
});

test('this device sends no faster than one message every two seconds and ten a minute', () => {
  resetSent();
  assert.equal(sendWait(NOW), 0);
  noteSent(NOW);
  assert.equal(sendWait(NOW + 500), THROTTLE.gapMs - 500);
  let at = NOW;
  for (let n = 1; n < THROTTLE.perMinute; n++) noteSent((at += THROTTLE.gapMs));
  // the tenth went at NOW + 18 s: the eleventh waits for the first to be a minute old
  assert.equal(sendWait(at + THROTTLE.gapMs), NOW + 60_000 - (at + THROTTLE.gapMs));
  assert.equal(sendWait(NOW + 60_000), 0);
  resetSent();
});

test('list_providers names the free model of Gemini, GLM and OpenRouter', async () => {
  const op = ENGINE_OPERATIONS.find((o) => o.name === 'list_providers')!;
  const r = (await op.run({} as never, {})) as { providers: { id: string; free?: { model: string; limits: string } }[] };
  const free = Object.fromEntries(r.providers.filter((p) => p.free).map((p) => [p.id, p.free!.model]));
  assert.deepEqual(free, { openrouter: 'nvidia/nemotron-3-ultra-550b-a55b:free', gemini: 'gemini-3.8-flash', zhipu: 'glm-4.7-flash' });
});
