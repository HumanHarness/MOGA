// What a model's tool calls meet: a busy service is asked again, and a list sent as JSON text is taken as the list.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { apiTurn, RETRY } from '../agent/api-chat.ts';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { registry, unquoteJson } from '../ops/registry.ts';
import { applyPatch, Project } from '../ops/project.ts';
import { hexOf } from '../ops/code-rules.ts';

test('a 429 or 5xx from the model service is retried before the turn fails', async (t) => {
  const was = RETRY.ms;
  RETRY.ms = 1;
  t.after(() => (RETRY.ms = was));
  let calls = 0;
  t.mock.method(globalThis, 'fetch', async () => {
    calls++;
    if (calls === 1) return Response.json({ error: { message: 'Rate limit exceeded' } }, { status: 429 });
    if (calls === 2) return new Response('bad gateway', { status: 502 });
    return Response.json({ model: 'm', choices: [{ message: { role: 'assistant', content: 'done' } }] });
  });
  const tools = { list: async () => [], call: async () => ({ ok: true, text: 'ok' }), close() {} };
  const r = await apiTurn(
    { url: 'https://x', key: 'k', model: 'm', provider: 'opencode-go' },
    tools,
    { system: '', prompt: 'hi', conversation: 'c1', projectDir: '', repo: '' },
    () => {},
  );
  assert.equal(r.text, 'done');
  assert.equal(calls, 3);
});

test('a request that goes quiet is asked again instead of holding the turn', async (t) => {
  const was = RETRY.wait;
  RETRY.wait = 50;
  t.after(() => (RETRY.wait = was));
  let calls = 0;
  t.mock.method(globalThis, 'fetch', async (_url: string, init: RequestInit) => {
    calls++;
    // the first answer never comes: only the request's own signal ends it
    if (calls === 1) return new Promise<Response>((_, fail) => init.signal!.addEventListener('abort', () => fail(init.signal!.reason)));
    return Response.json({ model: 'm', choices: [{ message: { role: 'assistant', content: 'done' } }] });
  });
  const tools = { list: async () => [], call: async () => ({ ok: true, text: 'ok' }), close() {} };
  const r = await apiTurn(
    { url: 'https://x', key: 'k', model: 'm', provider: 'opencode-go' },
    tools,
    { system: '', prompt: 'hi', conversation: 'c1', projectDir: '', repo: '' },
    () => {},
  );
  assert.equal(r.text, 'done');
  assert.equal(calls, 2);
});

test('a request whose connection dropped is asked again', async (t) => {
  const was = RETRY.ms;
  RETRY.ms = 1;
  t.after(() => (RETRY.ms = was));
  let calls = 0;
  t.mock.method(globalThis, 'fetch', async () => {
    calls++;
    if (calls === 1) throw new TypeError('fetch failed');
    return Response.json({ model: 'm', choices: [{ message: { role: 'assistant', content: 'done' } }] });
  });
  const tools = { list: async () => [], call: async () => ({ ok: true, text: 'ok' }), close() {} };
  const r = await apiTurn(
    { url: 'https://x', key: 'k', model: 'm', provider: 'opencode-go' },
    tools,
    { system: '', prompt: 'hi', conversation: 'c2', projectDir: '', repo: '' },
    () => {},
  );
  assert.equal(r.text, 'done');
  assert.equal(calls, 2);
});

test('a turn has no bound on its steps: it goes on until the model answers without a call', async (t) => {
  let calls = 0;
  t.mock.method(globalThis, 'fetch', async () => {
    calls++;
    const message =
      calls <= 60
        ? { role: 'assistant', content: null, tool_calls: [{ id: `c${calls}`, type: 'function', function: { name: 'look', arguments: '{}' } }] }
        : { role: 'assistant', content: 'done' };
    return Response.json({ model: 'm', choices: [{ message }] });
  });
  const tools = { list: async () => [{ name: 'look', inputSchema: { type: 'object' } }], call: async () => ({ ok: true, text: 'ok' }), close() {} };
  const r = await apiTurn(
    { url: 'https://x', key: 'k', model: 'm', provider: 'opencode-go' },
    tools,
    { system: '', prompt: 'hi', conversation: 'c3', projectDir: '', repo: '' },
    () => {},
  );
  assert.equal(r.text, 'done');
  assert.equal(calls, 61);
});

test('a 4xx other than 429 fails at once, and retries stop after RETRY.tries', async (t) => {
  const was = RETRY.ms;
  RETRY.ms = 1;
  t.after(() => (RETRY.ms = was));
  let calls = 0;
  t.mock.method(globalThis, 'fetch', async () => {
    calls++;
    return Response.json({ error: { message: 'Rate limit exceeded' } }, { status: 429 });
  });
  const tools = { list: async () => [], call: async () => ({ ok: true, text: 'ok' }), close() {} };
  const turn = { system: '', prompt: 'hi', conversation: 'c1', projectDir: '', repo: '' };
  await assert.rejects(
    apiTurn({ url: 'https://x', key: 'k', model: 'm', provider: 'p' }, tools, turn, () => {}),
    /m is rate limited on p/,
  );
  assert.equal(calls, RETRY.tries);
  calls = 0;
  t.mock.method(globalThis, 'fetch', async () => {
    calls++;
    return Response.json({ error: { message: 'Invalid credential' } }, { status: 401 });
  });
  await assert.rejects(
    apiTurn({ url: 'https://x', key: 'k', model: 'm', provider: 'p' }, tools, turn, () => {}),
    /401/,
  );
  assert.equal(calls, 1);
});

test('a list or object sent as its JSON text is parsed; other strings stay', () => {
  assert.deepEqual(unquoteJson({ q: 'x', kind: '["rule", "skill"]' }), { q: 'x', kind: ['rule', 'skill'] });
  assert.deepEqual(unquoteJson({ patch: '{"a": 1}' }), { patch: { a: 1 } });
  assert.equal(unquoteJson({ q: '[not json' }), null);
  assert.equal(unquoteJson({ q: 'plain' }), null);
});

test('a patch path names list items by id, and a missing step says what is there', () => {
  const doc = {
    elements: [
      { id: 'intro', type: 'composition', elements: [{ id: 'title', props: { x: 1 } }] },
      { id: 'team', type: 'composition', elements: [{ id: 'card1', props: { x: 2 } }] },
    ],
  };
  const out = applyPatch(doc, [{ op: 'replace', path: '/elements/team/elements/card1/props/x', value: 9 }]);
  assert.equal(out.elements[1].elements[0].props.x, 9);
  assert.equal(applyPatch(doc, [{ op: 'remove', path: '/elements/intro/elements/title' }]).elements[0].elements.length, 0);
  assert.throws(
    () => applyPatch(doc, [{ op: 'replace', path: '/elements/team/elements/card9/props/x', value: 1 }]),
    /nothing at "card9" under \/elements\/team\/elements \(there: card1\)/,
  );
});

test('a composition that is not there names the composition holding an element of that id, and what there is', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-missing-'));
  fs.writeFileSync(path.join(dir, 'moga.json'), '{ "name": "demo" }\n');
  fs.mkdirSync(path.join(dir, 'compositions'));
  fs.writeFileSync(
    path.join(dir, 'compositions', 'teaser.json'),
    JSON.stringify({ version: 2, meta: {}, elements: [{ id: 'team', type: 'composition', elements: [] }] }),
  );
  const p = new Project(dir);
  assert.throws(() => p.get('compositions', 'team'), /element of composition "teaser".*The compositions: teaser/);
});

test('one item where a list is wanted becomes a list of one', () => {
  const schema = { properties: { kind: { type: 'array' }, q: { type: 'string' } } };
  assert.deepEqual(unquoteJson({ q: 'x', kind: 'rule' }, schema), { q: 'x', kind: ['rule'] });
  assert.equal(unquoteJson({ q: 'x' }, schema), null);
});

test('a kind said as its plural, or a few with commas, is the word the list takes', () => {
  const schema = { properties: { kind: { type: 'array', items: { enum: ['composition', 'template'] } }, as: { enum: ['rule', 'skill'] } } };
  assert.deepEqual(unquoteJson({ kind: 'compositions' }, schema), { kind: ['composition'] });
  assert.deepEqual(unquoteJson({ kind: 'compositions, templates' }, schema), { kind: ['composition', 'template'] });
  assert.deepEqual(unquoteJson({ kind: ['templates'] }, schema), { kind: ['template'] });
  assert.deepEqual(unquoteJson({ as: 'skills' }, schema), { as: 'skill' });
});

test('a number, a yes/no or a list of numbers sent as text is the value it says; a field that takes text keeps it', () => {
  const schema = {
    properties: {
      max_edge: { type: 'integer' },
      scale: { type: 'number' },
      background: { type: 'boolean' },
      at: { type: 'array', items: { type: 'number' } },
      t: { anyOf: [{ type: ['number', 'string'] }, { type: 'array' }] },
      name: { type: 'string' },
    },
  };
  assert.deepEqual(unquoteJson({ max_edge: '800', scale: ' 0.5 ', background: 'true', at: ['1', 2.5] }, schema), {
    max_edge: 800,
    scale: 0.5,
    background: true,
    at: [1, 2.5],
  });
  assert.deepEqual(unquoteJson({ t: '[0.5, 11]' }, schema), { t: [0.5, 11] });
  // "3.5" is a time a string field takes as it is, and a name stays a name
  assert.equal(unquoteJson({ t: '3.5', name: '12' }, schema), null);
  assert.equal(unquoteJson({ scale: 'big' }, schema), null);
});

test('a value of the wrong type is refused naming the type wanted and what came', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-types-'));
  fs.writeFileSync(path.join(dir, 'moga.json'), '{ "name": "demo" }\n');
  const ctx = { project: new Project(dir), outDir: path.join(dir, 'out') } as never;
  await assert.rejects(
    registry.runOp('look', { composition: 'main', max_edge: 'big' }, ctx),
    /max_edge must be integer.*max_edge came as the text "big": send an integer/,
  );
});

test('replace of a key that is not there says to add it', () => {
  assert.throws(
    () => applyPatch({ props: { x: 1 } }, [{ op: 'replace', path: '/props/fontSize', value: 2 }]),
    /there: x\); "replace" needs a value already there; "add" sets one/,
  );
});

test("a code rule's colour helpers take a pixel as frames give it", () => {
  assert.equal(hexOf([26, 115, 232, 255]), '#1a73e8');
  assert.equal(hexOf('#ffffff'), '#ffffff');
  assert.throws(() => hexOf(42 as unknown as string), /hex string .* or a pixel/);
});

test('an invalid input says each field once, with the values an enum allows', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-in-'));
  fs.writeFileSync(path.join(dir, 'moga.json'), '{ "name": "demo" }\n');
  const ctx = { project: new Project(dir) } as never;
  await assert.rejects(registry.runOp('search', { q: 'x', kind: 'feedbak' }, ctx), /kind must be one of .*"rule".*, or must be array$/);
});
