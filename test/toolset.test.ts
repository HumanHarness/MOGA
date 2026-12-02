// What an agent turn sends the model: the operations editing needs, the rest one line each until loaded, the app's
// own operations never; and tool answers as small as they can say the same thing.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { registry } from '../ops/registry.ts';
import { FILE_TOOLS } from '../agent/files.ts';
import { APP_ONLY, CORE, LOAD, gist, toolset } from '../agent/toolset.ts';
import { compactResult } from '../agent/results.ts';

const all = [...registry.operations.map((o) => ({ name: o.name, description: o.description, inputSchema: o.input })), ...FILE_TOOLS];
const names = (s: ReturnType<typeof toolset>) => s.functions().map((f) => f.function.name);

test('a turn starts with the core operations, the file tools and load_tools; the app-only ones are left out', () => {
  const s = toolset(all);
  const sent = names(s);
  for (const n of CORE) assert.ok(sent.includes(n), n);
  for (const t of FILE_TOOLS) assert.ok(sent.includes(t.name), t.name);
  assert.equal(sent.at(-1), LOAD);
  for (const n of APP_ONLY) assert.ok(!sent.includes(n), n);
  // a fraction of every schema
  assert.ok(JSON.stringify(s.functions()).length < JSON.stringify(all).length / 4);
  // every operation that is not sent is listed in load_tools, with what it does
  const loader = s.functions().at(-1)!.function.description!;
  for (const o of registry.operations) if (!sent.includes(o.name) && !APP_ONLY.has(o.name)) assert.match(loader, new RegExp(`\\b${o.name} \\(`));
  for (const n of ['chat_send', 'beta_redeem']) assert.doesNotMatch(loader, new RegExp(`\\b${n}\\b`));
});

test('an operation the prompt names is sent from the start; one loaded or called later joins the next request', () => {
  const s = toolset(all, '<skill name="rule">… list_features, then pick_variant …</skill>');
  assert.ok(names(s).includes('list_features') && names(s).includes('pick_variant'));
  assert.ok(!names(s).includes('distill'));
  const before = s.functions().at(-1);
  assert.deepEqual(s.load(['distill', 'nope', 'set_props']), { loaded: ['distill'], unknown: ['nope'] });
  assert.ok(names(s).includes('distill'));
  // load_tools' text does not change, so the cached prefix of the request holds
  assert.deepEqual(s.functions().at(-1), before);
  assert.ok(s.has('render') && !s.has('chat_send'));
});

test('gist keeps the first sentence, cut short', () => {
  assert.equal(gist('Read one asset definition. More text.'), 'Read one asset definition');
  assert.ok(gist('word '.repeat(40)).length <= 80);
});

test('tool answers go in as compact JSON, and a long one is cut with how to ask for less', () => {
  assert.equal(compactResult('get_asset', JSON.stringify({ a: [1, 2], b: 'x' }, null, 2)), '{"a":[1,2],"b":"x"}');
  assert.equal(compactResult('read', '  1\thello'), '  1\thello');
  const long = compactResult('timeline', JSON.stringify({ x: 'y'.repeat(50) }), 20);
  assert.match(long, /^\{"x":"yyyyyyyyyyyyyy/);
  assert.match(long, /\[timeline: \d+ more characters cut; ask for less/);
});

test("an edit's answer leaves out the document it saved and keeps what lint found and the reminder", () => {
  const answer = { version: 1, meta: { title: 't' }, scenes: [{ id: 'a', layers: [] }], lint: { errors: 0, warnings: 1, issues: [] }, reminder: 'r' };
  assert.deepEqual(JSON.parse(compactResult('set_props', JSON.stringify(answer, null, 2))), {
    saved: '1 scenes (get_composition reads it)',
    lint: { errors: 0, warnings: 1, issues: [] },
    reminder: 'r',
  });
  // reading a composition keeps it whole
  const doc = { version: 1, scenes: [{ id: 'a' }] };
  assert.deepEqual(JSON.parse(compactResult('get_composition', JSON.stringify(doc))), doc);
});
