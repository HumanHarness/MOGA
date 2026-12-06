// What model calls used and cost (ops/usage.ts, ops/pricing.ts): each service's usage read the same way, an API turn
// that reports every call as it happens, and a period's report costed at the price table.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { registry } from '../ops/registry.ts';
import { createContext } from '../ops/context.ts';
import { addToReply, costOfRecord, fromClaudeCode, fromCodex, fromCompletion, readUsage, recordUsage, usageReport } from '../ops/usage.ts';
import { costOf, modelKey, priceOf } from '../ops/pricing.ts';
import { apiTurn } from '../agent/api-chat.ts';
import type { TurnEvent } from '../agent/turn.ts';
import { tmpProject } from './helpers.ts';

process.env.MOGA_HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-home-'));
const ctx = createContext(tmpProject());
const run = (name: string, input: Record<string, unknown>): Promise<any> => registry.run(name, input, ctx);
const reset = () => fs.rmSync(path.join(process.env.MOGA_HOME!, 'usage.jsonl'), { force: true });

test('every service is read into the same kinds: input without the cache, cache read, cache write, output', () => {
  // DeepSeek counts its cache hits and misses
  assert.deepEqual(
    fromCompletion('deepseek', 'deepseek-chat', { prompt_tokens: 1000, completion_tokens: 50, prompt_cache_hit_tokens: 800, prompt_cache_miss_tokens: 200 }),
    { provider: 'deepseek', model: 'deepseek-chat', input: 200, output: 50, cacheRead: 800, cacheWrite: 0 },
  );
  // OpenAI-style prompt tokens include the cached ones; OpenRouter adds the cost
  assert.deepEqual(
    fromCompletion('openrouter', 'openai/gpt-5.5', {
      prompt_tokens: 1000,
      completion_tokens: 300,
      prompt_tokens_details: { cached_tokens: 600 },
      completion_tokens_details: { reasoning_tokens: 100 },
      cost: 0.012,
    }),
    { provider: 'openrouter', model: 'openai/gpt-5.5', input: 400, output: 300, cacheRead: 600, cacheWrite: 0, reasoning: 100, reported: 0.012 },
  );
  assert.equal(fromCompletion('x', 'y', undefined), null);
  // OpenCode Go on a plan charges 0 and says what the call is worth at list price
  assert.deepEqual(
    fromCompletion('opencode-go', 'deepseek-v4.1-flash', {
      prompt_tokens: 32,
      completion_tokens: 5,
      prompt_tokens_details: { cached_tokens: 0 },
      cost: 0,
      opencode: { billing_source: 'go-plus', list_cost: 7.8e-6, tokens: { input: 32, output: 5, cache_read: 0, cache_write_5m: 0 } },
    }),
    { provider: 'opencode-go', model: 'deepseek-v4.1-flash', input: 32, output: 5, cacheRead: 0, cacheWrite: 0, reported: 7.8e-6, billing: 'subscription' },
  );
  assert.deepEqual(
    fromClaudeCode({ 'claude-sonnet-5-5': { inputTokens: 10, outputTokens: 400, cacheReadInputTokens: 30000, cacheCreationInputTokens: 2000, costUSD: 0.02 } }),
    [{ provider: 'anthropic', model: 'claude-sonnet-5-5', input: 10, output: 400, cacheRead: 30000, cacheWrite: 2000, reported: 0.02 }],
  );
  assert.deepEqual(fromCodex('gpt-5.5', { inputTokens: 5000, cachedInputTokens: 4000, outputTokens: 200, reasoningOutputTokens: 50 }), {
    provider: 'openai',
    model: 'gpt-5.5',
    input: 1000,
    output: 200,
    cacheRead: 4000,
    cacheWrite: 0,
    reasoning: 50,
  });
});

test('a model finds its price without its provider prefix or a context tag; a price of my own wins', async () => {
  assert.equal(modelKey('deepseek/DeepSeek-V4.1-Flash'), 'deepseek-v4.1-flash');
  assert.equal(priceOf('claude-opus-5-5[1m]')?.model, 'claude-opus-5-5');
  assert.equal(priceOf('claude-opus-5-5-20261001')?.model, 'claude-opus-5-5');
  assert.equal(priceOf('some-unknown-model'), undefined);
  // a million of each kind
  assert.equal(costOf({ input: 1e6, output: 1e6, cacheRead: 1e6, cacheWrite: 1e6 }, { input: 2, output: 10, cacheRead: 0.1, cacheWrite: 2.5 }), 14.6);
  // cache without its own price costs as input
  assert.equal(costOf({ input: 0, output: 0, cacheRead: 1e6, cacheWrite: 0 }, { input: 2, output: 12 }), 2);
  await run('set_price', { model: 'qwen-4-max', input: 0.6, output: 2.5, cacheRead: 0.15 });
  assert.deepEqual(
    (await run('list_prices', {})).prices.find((p: { model: string }) => p.model === 'qwen-4-max'),
    { model: 'qwen-4-max', input: 0.6, output: 2.5, cacheRead: 0.15, source: 'mine' },
  );
  await assert.rejects(run('set_price', { model: 'qwen-4-max', input: 1 }), /input and output/);
  await run('set_price', { model: 'qwen-4-max', remove: true });
  assert.equal(priceOf('qwen-4-max'), undefined);
});

test('an API turn reports every model call as it happens', async (t) => {
  reset();
  let calls = 0;
  t.mock.method(globalThis, 'fetch', async () => {
    calls++;
    const usage = { prompt_tokens: 1000 * calls, completion_tokens: 100, prompt_cache_hit_tokens: 900, prompt_cache_miss_tokens: 1000 * calls - 900 };
    const message =
      calls === 1
        ? { role: 'assistant', content: null, tool_calls: [{ id: 't1', type: 'function', function: { name: 'info', arguments: '{}' } }] }
        : { role: 'assistant', content: 'done' };
    return Response.json({ model: 'deepseek-v4.1-flash', usage, choices: [{ message }] });
  });
  const events: TurnEvent[] = [];
  const tools = { list: async () => [], call: async () => ({ ok: true, text: 'ok' }), close() {} };
  await apiTurn(
    { url: 'https://x', key: 'k', model: 'deepseek-v4.1-flash', provider: 'opencode-go' },
    tools,
    { system: '', prompt: 'hi', conversation: 'c1', projectDir: '', repo: '' },
    (e) => events.push(e),
  );
  const used = events.filter((e) => e.kind === 'usage');
  assert.equal(used.length, 2);
  assert.deepEqual(used[1], {
    kind: 'usage',
    billing: 'key',
    usage: { provider: 'opencode-go', model: 'deepseek-v4.1-flash', input: 1100, output: 100, cacheRead: 900, cacheWrite: 0 },
  });
});

test("a reported cost wins over the price, and is split by kind in the price's proportions", () => {
  // deepseek-chat: 1M input is $0.14, 1M output $0.28, 1M cache read $0.0028; the service says half that (off-peak)
  const r = { provider: 'deepseek', model: 'deepseek-chat', input: 1e6, output: 1e6, cacheRead: 1e6, cacheWrite: 0 };
  const atPrice = costOfRecord(r);
  assert.equal(atPrice.source, 'price');
  assert.equal(Math.round(atPrice.cost * 1e4) / 1e4, 0.4228);
  assert.equal(Math.round(atPrice.cacheSaved * 1e4) / 1e4, 0.1372);
  const reported = costOfRecord({ ...r, reported: 0.2114 });
  assert.equal(reported.source, 'reported');
  assert.equal(reported.cost, 0.2114);
  assert.equal(Math.round(reported.spend!.output * 1e4) / 1e4, 0.14);
  assert.equal(Math.round(reported.spend!.cacheRead * 1e5) / 1e5, 0.0014);
  // a model with no price: the reported cost counts, unsplit
  const unknown = costOfRecord({ ...r, model: 'mystery', reported: 0.5 });
  assert.deepEqual([unknown.cost, unknown.spend], [0.5, null]);
  assert.equal(costOfRecord({ ...r, model: 'mystery' }).source, 'none');
});

test('a period: totals, a bar per day split by model, each model costed, the latest calls first', async () => {
  reset();
  const now = new Date(2026, 11, 1, 15, 0);
  const at = (daysAgo: number, h = 10) => new Date(2026, 11, 1 - daysAgo, h).toISOString();
  const base = { engine: 'api', purpose: 'chat' as const, billing: 'key' as const, cacheWrite: 0 };
  recordUsage({ ...base, at: at(0), provider: 'deepseek', model: 'deepseek-chat', input: 1e6, output: 1e6, cacheRead: 1e6 });
  recordUsage({
    ...base,
    at: at(2),
    provider: 'anthropic',
    model: 'claude-sonnet-5-5',
    input: 1e6,
    output: 0,
    cacheRead: 0,
    engine: 'claude',
    billing: 'subscription',
  });
  recordUsage({ ...base, at: at(2), provider: 'custom', model: 'my-model', input: 5, output: 5, cacheRead: 0 });
  recordUsage({ ...base, at: at(30), provider: 'deepseek', model: 'deepseek-chat', input: 1e6, output: 0, cacheRead: 0 });
  // a call that used nothing is not kept
  recordUsage({ ...base, provider: 'deepseek', model: 'deepseek-chat', input: 0, output: 0, cacheRead: 0 });
  assert.equal(readUsage().length, 4);

  const r = usageReport({ period: '7d', now });
  assert.equal(r.buckets.length, 7);
  assert.equal(r.start, '2026-11-25');
  assert.equal(r.end, '2026-12-01');
  assert.equal(r.totals.calls, 3);
  assert.equal(r.totals.unpriced, 1);
  // deepseek-chat: 1M input at 0.14, 1M output at 0.28, 1M cache read at 0.0028; sonnet: 1M input at 2
  assert.equal(Math.round(r.totals.cost * 1e4) / 1e4, 2.4228);
  assert.equal(Math.round(r.totals.spend.input * 1e4) / 1e4, 2.14);
  assert.equal(Math.round(r.totals.spend.cacheRead * 1e4) / 1e4, 0.0028);
  assert.deepEqual(r.series, ['claude-sonnet-5-5', 'deepseek-chat', 'my-model']);
  assert.equal(r.buckets[4]!.parts['claude-sonnet-5-5']!.cost, 2);
  assert.equal(r.buckets[6]!.parts['deepseek-chat']!.tokens, 3e6);
  assert.deepEqual(
    r.models.map((m) => [m.model, m.billing, m.price ? m.price.input : null]),
    [
      ['claude-sonnet-5-5', 'subscription', 2],
      ['deepseek-chat', 'key', 0.14],
      ['my-model', 'key', null],
    ],
  );
  assert.equal(r.recent[0]!.model, 'deepseek-chat');
  assert.equal(r.recent.at(-1)!.cost, 2);
  assert.equal(r.recent.find((x) => x.model === 'my-model')!.cost, null);

  // today goes by the hour; by service groups the series
  const today = usageReport({ period: 'today', by: 'provider', now });
  assert.equal(today.buckets.length, 24);
  assert.deepEqual(Object.keys(today.buckets[10]!.parts), ['deepseek']);
  assert.equal(usageReport({ period: '12w', now }).totals.calls, 4);
  // the operation is the same report
  assert.equal((await run('usage', { period: '4w' })).period, '4w');
});

test("a period by project, latest used first: each project's cost, the models it used and each one's share of its tokens", async () => {
  reset();
  const now = new Date(2026, 11, 1, 15, 0);
  const at = new Date(2026, 11, 1, 10).toISOString();
  const base = { at, engine: 'api', purpose: 'chat' as const, billing: 'key' as const, cacheRead: 0, cacheWrite: 0 };
  // Promo: 3M deepseek tokens and 1M sonnet tokens; Launch: one reported call; one call outside any project
  recordUsage({ ...base, project: 'Promo', provider: 'deepseek', model: 'deepseek-chat', input: 1e6, output: 2e6 });
  recordUsage({ ...base, project: 'Promo', provider: 'anthropic', model: 'claude-sonnet-5-5', input: 1e6, output: 0 });
  recordUsage({ ...base, project: 'Launch', provider: 'openrouter', model: 'deepseek-chat', input: 10, output: 10, reported: 5 });
  recordUsage({ ...base, at: new Date(2026, 10, 30, 9).toISOString(), provider: 'custom', model: 'my-model', input: 5, output: 5 });
  recordUsage({ ...base, at: new Date(2026, 11, 1, 12).toISOString(), project: 'Promo', provider: 'deepseek', model: 'deepseek-chat', input: 0, output: 1 });

  const r = usageReport({ period: '7d', now });
  assert.deepEqual(
    r.projects.map((p) => [p.project, p.calls, Math.round(p.cost * 1e4) / 1e4]),
    [
      ['Promo', 3, 2.7],
      ['Launch', 1, 5],
      [null, 1, 0],
    ],
  );
  const promo = r.projects.find((p) => p.project === 'Promo')!;
  // the cost is the same costOfRecord the whole period uses: deepseek 0.14 + 2 × 0.28, sonnet 2
  assert.deepEqual(
    promo.models.map((m) => [m.model, m.tokens, m.share, Math.round(m.cost * 1e4) / 1e4]),
    [
      ['deepseek-chat', 3e6 + 1, (3e6 + 1) / (4e6 + 1), 0.7],
      ['claude-sonnet-5-5', 1e6, 1e6 / (4e6 + 1), 2],
    ],
  );
  assert.equal(r.projects.at(-1)!.models[0]!.unpriced, 1);
  // the projects add up to the period
  assert.equal(Math.round(r.projects.reduce((s, p) => s + p.cost, 0) * 1e6), Math.round(r.totals.cost * 1e6));
  assert.equal(promo.last, new Date(2026, 11, 1, 12).toISOString());
  // the operation is the same report, over the 7 days up to the real now (the calls above may have left it by then)
  assert.deepEqual((await run('usage', {})).projects, usageReport({ period: '7d' }).projects);
  // one project's calls alone: the whole report narrows to it
  const one = usageReport({ period: '7d', project: 'Launch', now });
  assert.deepEqual([one.totals.calls, one.totals.cost, one.projects.map((p) => p.project)], [1, 5, ['Launch']]);
});

test("a reply's cost adds up its calls, and is not known once one has no price", () => {
  const call = (model: string, reported?: number) => ({
    provider: 'x',
    model,
    input: 1000,
    output: 100,
    cacheRead: 0,
    cacheWrite: 0,
    ...(reported === undefined ? {} : { reported }),
  });
  const one = addToReply(undefined, call('deepseek-v4.1-flash', 0.5));
  assert.deepEqual(one, { input: 1000, output: 100, cost: 0.5, costSource: 'reported' });
  const two = addToReply(one, call('deepseek-v4.1-flash'));
  assert.equal(two.costSource, 'price', 'part of it at the official price');
  assert.ok(Math.abs(two.cost! - (0.5 + (1000 * 0.3 + 100 * 1.2) / 1e6)) < 1e-12);
  const three = addToReply(two, call('no-such-model'));
  assert.equal(three.cost, undefined);
  assert.equal(addToReply(three, call('deepseek-v4.1-flash')).cost, undefined, 'stays unknown');
});
