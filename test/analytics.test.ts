// Usage analytics (ops/analytics.ts): nothing is sent in tests, before a person says yes or after a no, and an event
// carries only the names and numbers its list allows.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { analyticsStatus, clean, eventOf, setAnalytics, track } from '../ops/analytics.ts';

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
  assert.deepEqual(eventOf({ t, lvl: 'error', ev: 'op.render', surface: 'http', ref: 'E-0001' }), ['error_hit', { where: 'op.render', surface: 'http' }]);
  assert.deepEqual(eventOf({ t, lvl: 'info', ev: 'agent.tool', data: { tool: 'still', input: { composition: 'x' } } }), [
    'agent_tool_used',
    { tool: 'still', ok: true },
  ]);
  assert.equal(eventOf({ t, lvl: 'info', ev: 'agent.turn', data: { chars: 30 } }), null);
});
