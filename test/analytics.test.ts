// Usage analytics (ops/analytics.ts): nothing is sent in tests, before a person says yes or after a no, and an event
// carries only the names and numbers its list allows.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { analyticsStatus, clean, eventOf, exceptionOf, frameOf, modelOf, setAnalytics, setFeedbackText, track } from '../ops/analytics.ts';

process.env.MOGA_HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-home-'));
process.env.MOGA_POSTHOG_KEY = 'phc_test';

test('a person is asked once: unanswered at first, the answer kept in the MOGA home', () => {
  assert.equal(analyticsStatus().enabled, null);
  setAnalytics(true);
  const saved = JSON.parse(fs.readFileSync(path.join(process.env.MOGA_HOME!, 'analytics.json'), 'utf8'));
  assert.equal(saved.enabled, true);
  assert.match(saved.id, /^[0-9a-f-]{36}$/);
  setAnalytics(false);
  assert.equal(analyticsStatus().enabled, false);
});

test('nothing is sent from a test run, whatever the answer', () => {
  setAnalytics(true);
  assert.equal(analyticsStatus().available, false);
  assert.equal(track('app_opened', { platform: 'darwin' }), false);
  setAnalytics(false);
});

test('an event keeps only its own properties, and only names, numbers and booleans', () => {
  assert.deepEqual(clean('operation_ran', { op: 'set_props', surface: 'http', ok: true, ms: 12, input: { text: 'secret' } }), {
    op: 'set_props',
    surface: 'http',
    ok: true,
    ms: 12,
  });
  // a person's words, a path or a long value never pass as a name
  assert.deepEqual(clean('agent_tool_used', { tool: 'Read /Users/me/project/a.json', ok: true }), { ok: true });
  assert.deepEqual(clean('settings_opened', { section: '我的工程很酷' }), {});
  assert.equal(clean('made_up_event', {}), null);
});

test('log steps become events: changes, agent steps and errors, never reads', () => {
  const t = new Date().toISOString();
  assert.deepEqual(eventOf({ t, lvl: 'info', ev: 'op.set_props', surface: 'mcp', ok: true, ms: 5 }), [
    'operation_ran',
    { op: 'set_props', surface: 'mcp', ok: true, ms: 5 },
  ]);
  const [name, props] = eventOf({ t, lvl: 'error', ev: 'op.render', surface: 'http', src: 'server', ref: 'E-0001', data: { kind: 'TypeError' } })!;
  assert.equal(name, 'error_hit');
  assert.deepEqual(clean(name, props), { where: 'op.render', surface: 'http', src: 'server', kind: 'TypeError', ref: 'E-0001' });
  assert.deepEqual(eventOf({ t, lvl: 'info', ev: 'agent.tool', data: { tool: 'still', input: { composition: 'x' } } }), [
    'agent_tool_used',
    { tool: 'still', ok: true },
  ]);
  assert.equal(eventOf({ t, lvl: 'info', ev: 'agent.turn', data: { chars: 30 } }), null);
});

test('a model call carries its service, model, tokens by kind and cost; a model a person typed is never sent', () => {
  const t = new Date().toISOString();
  const data = {
    engine: 'api',
    provider: 'opencode-go',
    model: 'DeepSeek-V4.1-Flash',
    billing: 'subscription',
    input: 1200,
    output: 300,
    cacheRead: 8000,
    cacheWrite: 0,
    reasoning: 40,
    cost: 0.0021,
    costSource: 'reported',
  };
  const [name, props] = eventOf({ t, lvl: 'info', ev: 'agent.model_call', data })!;
  assert.deepEqual(clean(name, props), {
    engine: 'api',
    provider_kind: 'opencode_go',
    model_id: 'deepseek-v4.1-flash',
    billing: 'subscription',
    input_tokens: 1200,
    output_tokens: 300,
    cache_read_tokens: 8000,
    cache_write_tokens: 0,
    reasoning_tokens: 40,
    cost_usd: 0.0021,
    cost_source: 'reported',
  });
  assert.deepEqual(modelOf('custom', 'my-secret-finetune'), { provider_kind: 'other', model_id: 'other' });
  assert.deepEqual(modelOf('ollama', 'llama3'), { provider_kind: 'other', model_id: 'other' });
  assert.deepEqual(modelOf('anthropic', 'claude-sonnet-5-5'), { provider_kind: 'anthropic', model_id: 'claude-sonnet-5-5' });
});

test('a turn names its engine and model and adds up its calls', () => {
  const t = new Date().toISOString();
  const data = {
    engine: 'claude-code',
    provider: 'anthropic',
    model: 'claude-opus-5-5',
    tools: 4,
    calls: 3,
    inputTokens: 10,
    outputTokens: 20,
    cacheRead: 30,
    cacheWrite: 40,
    cost: 0.5,
    costSource: 'price',
  };
  const [name, props] = eventOf({ t, lvl: 'info', ev: 'agent.turn_end', ok: true, ms: 900, data })!;
  assert.deepEqual(clean(name, props), {
    engine: 'claude-code',
    provider_kind: 'anthropic',
    model_id: 'claude-opus-5-5',
    ok: true,
    ms: 900,
    tools: 4,
    calls: 3,
    input_tokens: 10,
    output_tokens: 20,
    cache_read_tokens: 30,
    cache_write_tokens: 40,
    cost_usd: 0.5,
    cost_source: 'price',
  });
});

test("an error's stack keeps MOGA's own file paths, never the folders above them or its message", () => {
  assert.deepEqual(frameOf('    at runOp (/Users/alice/secret-client/moga/ops/registry.ts:4687:9)'), {
    platform: 'custom',
    lang: 'javascript',
    function: 'runOp',
    filename: 'ops/registry.ts',
    lineno: 4687,
    colno: 9,
    in_app: true,
    resolved: true,
  });
  assert.equal(frameOf('    at C:\\Users\\bob\\web\\moga\\studio\\api.ts:40:3')?.filename, 'studio/api.ts');
  assert.equal(frameOf('look@http://localhost:5173/studio/features/look.tsx?t=1:12:4')?.filename, 'studio/features/look.tsx');
  assert.equal(frameOf('    at /home/carol/Notes/a.js:1:1')?.filename, 'a.js');
  assert.equal(frameOf('    at /home/carol/Notes/a.js:1:1')?.in_app, false);
  assert.equal(frameOf('TypeError: cannot read /Users/alice/file'), null);

  const stack = ['    at inner (/x/moga/core/a.ts:1:1)', '    at outer (/x/moga/ops/b.ts:2:2)'].join('\n');
  const ex = exceptionOf({ where: 'op.search', kind: 'TypeError', ref: 'E-1A2B' }, stack) as any;
  assert.equal(ex.$exception_list[0].type, 'TypeError');
  assert.equal(ex.$exception_list[0].value, 'op.search');
  // innermost last, as PostHog reads it
  assert.deepEqual(
    ex.$exception_list[0].stacktrace.frames.map((f: { function: string }) => f.function),
    ['outer', 'inner'],
  );
  assert.equal(ex.$exception_fingerprint, 'TypeError|op.search|core/a.ts:inner');
  assert.equal(ex.ref, 'E-1A2B');
  assert.equal(JSON.stringify(ex).includes('/x/'), false);
});

test('feedback text goes only when the person turned it on, and only with analytics', () => {
  setAnalytics(false);
  assert.throws(() => setFeedbackText(true), /analytics first/);
  setAnalytics(true);
  assert.equal(analyticsStatus().feedbackText, false);
  assert.equal(setFeedbackText(true).feedbackText, true);
  // a no to analytics takes it with it, and a later yes does not bring it back
  setAnalytics(false);
  setAnalytics(true);
  assert.equal(analyticsStatus().feedbackText, false);
  setAnalytics(false);
});

test('sharing feedback: the answer is kept once given, and what goes with it only while it is on', () => {
  setAnalytics(true);
  // the test above answered with the switch: that answers the question too
  assert.deepEqual([analyticsStatus().shareAsked, analyticsStatus().share], [true, { session: false, screenshot: false }]);
  // the question's yes, with the conversation but not the frame
  let s = setFeedbackText(true, { session: true, screenshot: false });
  assert.deepEqual([s.shareAsked, s.share], [true, { session: true, screenshot: false }]);
  // Settings changes one of them, the other stays
  s = setFeedbackText(true, { screenshot: true });
  assert.deepEqual(s.share, { session: true, screenshot: true });
  // a no is an answer too, and takes both with it
  s = setFeedbackText(false);
  assert.deepEqual([s.shareAsked, s.share], [true, { session: false, screenshot: false }]);
  setAnalytics(false);
});

test('a piece of feedback is counted by what it is about, never by its words', () => {
  const p = clean('feedback_given', {
    kind: 'mark',
    verdict: 'bad',
    scope: 'frame',
    framed: true,
    elements: 2,
    has_text: true,
    text_chars: 41,
    author: 'person',
    feedback_id: 'ex-m4k2a1',
    text: 'the logo bounces too much',
  });
  assert.deepEqual(p, {
    kind: 'mark',
    verdict: 'bad',
    scope: 'frame',
    framed: true,
    elements: 2,
    has_text: true,
    text_chars: 41,
    author: 'person',
    feedback_id: 'ex-m4k2a1',
  });
  assert.deepEqual(clean('fix_reviewed', { decision: 'rolled_back', units: 3, with_text: true, feedback: 'too slow' }), {
    decision: 'rolled_back',
    units: 3,
    with_text: true,
  });
});
