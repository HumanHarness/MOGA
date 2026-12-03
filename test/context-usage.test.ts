// How full a conversation's context is and what fills it (agent/context-usage.ts, chat_context): a prompt split by the
// tags MOGA wraps what the person brought in, an api transcript tallied by part and tool and scaled to the measured
// total, and a chat's breakdown through the operation.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { contextUsage, estimateTokens, splitPrompt, tallyTranscript, windowOf } from '../agent/context-usage.ts';
import { registry } from '../ops/registry.ts';
import { createContext } from '../ops/context.ts';
import { tmpProject } from './helpers.ts';

process.env.MOGA_HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-home-'));

test('a token estimate counts a CJK character as one, other text by four characters', () => {
  assert.equal(estimateTokens(''), 0);
  assert.equal(estimateTokens('abcdefgh'), 2);
  assert.equal(estimateTokens('标题再大一点'), 6);
});

test('a prompt splits into what the person wrote and what came with it', () => {
  const parts = splitPrompt(
    [
      '<skill name="promo">\nmake a promo of it\n</skill>',
      '<quote from="agent">the title slides in</quote>',
      '<mention kind="asset" name="logo" type="image" description="">\n</mention>',
      '<composition-now name="main" size="1920x1080" fps="30">\n  title text "Hi"\n</composition-now>',
      '标题再大一点',
    ].join('\n\n'),
  );
  assert.deepEqual(Object.keys(parts).sort(), ['composition', 'input', 'quotes', 'references', 'skills']);
  assert.equal(parts.input, 6);
});

test('an api transcript is tallied by part, each tool by its calls and answers, and scaled to what the model read', () => {
  const messages = [
    { role: 'system', content: 'x'.repeat(400) },
    { role: 'user', content: 'make the title bigger' },
    {
      role: 'assistant',
      content: null,
      reasoning_content: 'y'.repeat(200),
      tool_calls: [
        { id: 'a', function: { name: 'get_composition', arguments: '{"name":"main"}' } },
        { id: 'b', function: { name: 'run', arguments: '{"name":"undo","input":{}}' } },
      ],
    },
    { role: 'tool', tool_call_id: 'a', content: 'z'.repeat(800) },
    { role: 'tool', tool_call_id: 'b', content: 'ok' },
    { role: 'assistant', content: 'Done: the title is bigger.' },
  ];
  const tally = tallyTranscript(messages, 50);
  const estimated = contextUsage({ engine: 'deepseek', model: 'deepseek-v4.1-flash', tally });
  assert.equal(estimated.measured, false);
  assert.equal(estimated.window, 1_000_000);
  assert.equal(estimated.parts[0].source, 'tool-calls');
  const tools = estimated.parts[0].tools!;
  assert.deepEqual(
    tools.map((t) => [t.name, t.calls]),
    [
      ['get_composition', 1],
      ['undo', 1],
    ],
  );
  assert.deepEqual(new Set(estimated.parts.map((p) => p.source)), new Set(['system', 'tools', 'input', 'thinking', 'replies', 'tool-calls']));
  // a measured total: the parts scale to it, and the window the engine said wins
  const measured = contextUsage({ engine: 'claude', model: 'claude-opus-5-5', tally, measured: estimated.used * 2, window: 1_000_000 });
  assert.equal(measured.measured, true);
  assert.equal(measured.windowFrom, 'engine');
  const sum = measured.parts.reduce((n, p) => n + p.tokens, 0);
  assert.ok(Math.abs(sum - measured.used) <= measured.parts.length);
});

test("a model's window: known models, and a guess for the rest", () => {
  assert.deepEqual(windowOf('deepseek-v4.1-flash'), { window: 1_000_000, from: 'model' });
  assert.deepEqual(windowOf('claude-sonnet-5-5'), { window: 200_000, from: 'model' });
  assert.deepEqual(windowOf('claude-opus-5-5[1m]'), { window: 1_000_000, from: 'model' });
  assert.equal(windowOf('some-local-model').from, 'guess');
});

test("chat_context: a conversation's breakdown, and what a new one starts with", async () => {
  const ctx = createContext(tmpProject());
  const run = (name: string, input: Record<string, unknown>): Promise<any> => registry.run(name, input, ctx);
  const fresh = await run('chat_context', { engine: 'deepseek' });
  assert.equal(fresh.measured, false);
  assert.ok(fresh.parts.some((p: { source: string }) => p.source === 'system'));
  assert.ok(fresh.parts.some((p: { source: string }) => p.source === 'tools'));
  const c = await run('new_chat', { engine: 'claude' });
  const file = path.join(ctx.project.dir, 'chats', c.id + '.json');
  const saved = JSON.parse(fs.readFileSync(file, 'utf8'));
  saved.messages = [
    { id: 'm1', role: 'user', text: '标题再大一点', at: new Date().toISOString() },
    {
      id: 'm2',
      role: 'agent',
      text: 'Done.',
      at: new Date().toISOString(),
      status: 'done',
      thinking: [{ text: 'bigger title', at: 0, tools: 0 }],
      tools: [{ name: 'edit_elements', input: { composition: 'main' }, ok: true }],
      context: { tokens: 24_000, window: 200_000 },
    },
  ];
  fs.writeFileSync(file, JSON.stringify(saved));
  const used = await run('chat_context', { chat: c.id });
  assert.equal(used.measured, true);
  assert.equal(used.used, 24_000);
  assert.equal(used.window, 200_000);
  assert.equal(used.compactAt, undefined);
  const tools = used.parts.find((p: { source: string }) => p.source === 'tool-calls');
  assert.equal(tools.tools[0].name, 'edit_elements');
});

test("chat_context: an orchestrator's cost so far, its assignments' included, from the usage ledger", async () => {
  const { recordUsage } = await import('../ops/usage.ts');
  const ctx = createContext(tmpProject());
  const run = (name: string, input: Record<string, unknown>): Promise<any> => registry.run(name, input, ctx);
  const o = await run('new_chat', { engine: 'deepseek' });
  const a = await run('new_chat', { engine: 'deepseek' });
  // an assignment names the orchestrator that started it
  const file = path.join(ctx.project.dir, 'chats', a.id + '.json');
  fs.writeFileSync(file, JSON.stringify({ ...JSON.parse(fs.readFileSync(file, 'utf8')), parent: o.id }));
  const call = {
    provider: 'openrouter',
    model: 'x',
    input: 1000,
    output: 100,
    cacheRead: 0,
    cacheWrite: 0,
    engine: 'api',
    purpose: 'chat' as const,
    billing: 'key' as const,
    project: ctx.project.name,
  };
  recordUsage({ ...call, chat: o.id, reported: 0.25 });
  recordUsage({ ...call, chat: a.id, reported: 0.5 });
  recordUsage({ ...call, chat: a.id, model: 'no-price-model' });
  recordUsage({ ...call, chat: 'someone-else', reported: 9 });
  const u = await run('chat_context', { chat: o.id });
  assert.equal(u.cost.own, 0.25);
  assert.deepEqual(u.cost.assignments, { count: 1, cost: 0.5 });
  assert.equal(u.cost.total, 0.75);
  assert.equal(u.cost.calls, 3);
  assert.equal(u.cost.unpriced, 1);
});
