// The same gate runs in lint and the fast suite. Keep the operation inventory independent of the
// expected collaboration behavior, and exercise both MCP configurations without signing a person in.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { REPLACED, toolset } from '../agent/toolset.ts';
import { createMcpServer } from '../mcp/server.ts';
import { registry } from '../ops/registry.ts';
import { other, outputs } from './collaboration-operations.ts';
import { contracts, prior, reviewed, type Contract } from './feature-contracts.ts';

const root = path.resolve(import.meta.dirname, '..');
const read = (file: string) => fs.readFileSync(path.join(root, file), 'utf8');
const names = registry.operations.map((o) => o.name);
const entries = Object.entries({ ...reviewed, prior }).flatMap(([family, groups]) =>
  Object.entries(groups).flatMap(([surface, ops]) => ops.split(' ').map((name) => ({ name, surface, family }))),
);
const questions = ['keep', 'overwrite', 'retry', 'offline', 'permission', 'undo', 'recovery'] as const;
function checkEvidence(family: string, flow: Contract) {
  for (const question of questions) assert.ok(flow[question]?.trim(), family + ' needs a decision about ' + question);
  assert.match(flow.journey, /^[a-z][-a-z0-9]+$/);
  const journey = '.agents/skills/verify-moga/features/';
  assert.ok(read(journey + 'README.md').includes('(' + flow.journey + '.md)'), family + ' needs a linked Studio or harness journey');
  assert.ok(read(journey + flow.journey + '.md').trim());
  assert.match(flow.model, /^formal\/[a-z-]+\/[A-Za-z0-9]+$/);
  const module = path.basename(flow.model);
  assert.ok(read(flow.model + '.tla').includes('MODULE ' + module + ' '), family + ' needs a TLA+ module');
  assert.ok(read(path.dirname(flow.model) + '/check.mjs').includes("'" + module + "'"), family + ' needs a TLC runner');
  assert.match(flow.monkey, /^[a-z][-a-z0-9]+$/);
  const monkey = 'test/' + flow.monkey + '.test.ts';
  assert.ok(read('test/lists/fast.txt').split(/\r?\n/).includes(monkey), family + ' needs a registered replay test');
  assert.match(read(monkey), /\bschedules\(|\b(?:rng|seed|SEEDS)\b/, family + ' needs a seeded test');
}

test('every operation declares its audience and every project writer selects a reviewed feature', () => {
  assert.deepEqual(entries.map((x) => x.name).sort(), [...names].sort(), 'classify each new operation exactly once in test/feature-contracts.ts');
  const shared = new Set([...Object.values(outputs), other['private save history']].flatMap((s) => s.split(' ')));
  for (const { name, family } of entries) if (shared.has(name)) assert.notEqual(family, 'prior', 'missing collaboration decisions for ' + name);
  for (const [family, flow] of Object.entries(contracts)) checkEvidence(family, flow);
});

test('a missing decision or unlinked evidence fails feature review', () => {
  for (const key of [...questions, 'journey', 'model', 'monkey'] as const)
    assert.throws(() => checkEvidence('example', { ...contracts.document, [key]: '' }), key);
});

async function advertised(internal: boolean) {
  const [a, b] = InMemoryTransport.createLinkedPair();
  const { server } = createMcpServer(null, internal ? { by: { chat: 'qa', message: 'check' } } : {});
  const client = new Client({ name: 'moga-feature-review', version: '1' });
  try {
    await server.connect(a);
    await client.connect(b);
    const { tools } = await client.listTools();
    const offered = new Set(tools.map((t) => t.name));
    const loader = tools.find((t) => t.name === 'load_tools');
    if (loader) {
      assert.ok(offered.has('run'));
      const listed = new Set(loader.description?.match(/\b\w+\b/g));
      const more = names.filter((n) => !offered.has(n) && listed.has(n));
      const schemas = await client.callTool({ name: 'load_tools', arguments: { names: more } });
      assert.ok(!schemas.isError);
      const text = (schemas.content as { text: string }[]).map((c) => c.text).join('\n');
      const loaded = new Set([...text.matchAll(/^(\w+): /gm)].map((m) => m[1]));
      for (const n of more) if (loaded.has(n)) offered.add(n);
    }
    return offered;
  } finally {
    await client.close();
    await server.close();
  }
}

test('the harness and both MCP catalogs expose reviewed work and keep human decisions private', async () => {
  const internal = await advertised(true),
    external = await advertised(false);
  const agent = toolset(registry.operations.map((o) => ({ name: o.name, description: o.description, inputSchema: o.input })));
  for (const { name, surface } of entries) {
    if (surface === 'person') {
      assert.ok(!external.has(name) && !internal.has(name) && !agent.has(name), name + ' must remain personal');
      continue;
    }
    let tool = name;
    const visited = new Set<string>();
    while (Object.hasOwn(REPLACED, tool)) {
      assert.ok(!visited.has(tool), 'cyclic tool alias ' + name);
      visited.add(tool);
      tool = REPLACED[tool];
    }
    assert.ok(external.has(tool), name + ' needs an external MCP route via ' + tool);
    if (surface === 'both') {
      assert.ok(internal.has(tool) && agent.has(tool), name + ' needs an in-app route via ' + tool);
    } else {
      assert.ok(!internal.has(name) && !agent.has(name), name + ' is reserved for the app or external tools');
    }
  }
});
