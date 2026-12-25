// What an agent can call is pinned in agent/tools.json (issues #1856, #1905): it edits a composition as its file, and a
// new feature reaches it through the compiler's errors, lint, search and the guides (skills), not a tool of its own.
// Every operation not pinned there is the person's, in the Studio or on the command line. The list only shrinks: a
// new tool is the person's decision, after an A/B bench shows it does better than editing the file, and goes in
// approved with why.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { build } from 'esbuild';
import { registry } from '../ops/registry.ts';
import { FILE_TOOLS } from '../agent/files.ts';
import { AGENT_OPS, LOAD, RUN, toolset } from '../agent/toolset.ts';

const pinned = JSON.parse(fs.readFileSync(path.join(import.meta.dirname, '../agent/tools.json'), 'utf8')) as {
  sent: string[];
  loadable: string[];
  approved: Record<string, string>;
};
/** How many tools an agent may have at most: lower it when one goes, never raise it without the person's yes. */
const MOST = { sent: 10, loadable: 25 };

test('an agent calls only the tools pinned in agent/tools.json, and the list only shrinks', () => {
  const rule =
    "an agent edits the composition's file: make the compiler's errors, lint, search or a guide (skills/) say what it needs instead of adding a tool; a new one goes in approved with why, once an A/B bench shows it does better and the person agrees (AGENTS.md, Conversations)";
  for (const [name, why] of Object.entries(pinned.approved)) assert.ok(why.trim().length > 20, `approved ${name} needs its reason`);
  assert.ok(pinned.sent.length <= MOST.sent && pinned.loadable.length <= MOST.loadable, rule);
  // each name pinned is a tool there is, and the conversation sends exactly the ones pinned as sent
  const ops = new Set(registry.operations.map((o) => o.name));
  const files = new Set(FILE_TOOLS.map((t) => t.name));
  for (const n of [...pinned.loadable, ...Object.keys(pinned.approved)]) assert.ok(ops.has(n), `${n} is no operation: take it off agent/tools.json`);
  for (const n of pinned.sent) assert.ok(ops.has(n) || files.has(n) || n === LOAD || n === RUN, `${n} is no tool: take it off agent/tools.json`);
  const all = [...registry.operations.map((o) => ({ name: o.name, description: o.description, inputSchema: o.input })), ...FILE_TOOLS];
  const s = toolset(all);
  assert.deepEqual(
    s
      .functions()
      .map((f) => f.function.name)
      .sort(),
    [...pinned.sent].sort(),
  );
  for (const o of registry.operations) assert.equal(s.has(o.name), AGENT_OPS.has(o.name), o.name);
});

// docs/decisions/shared-serve.md#loss: `moga mcp` is one process for each agent, so what it loads each of them holds
test('moga mcp only forwards: it reaches no operation, renderer or engine', async () => {
  const r = await build({
    entryPoints: [path.join(import.meta.dirname, '../mcp/forward.ts')],
    absWorkingDir: path.join(import.meta.dirname, '..'),
    bundle: true,
    write: false,
    platform: 'node',
    format: 'esm',
    packages: 'external',
    metafile: true,
  });
  const [out] = Object.values(r.metafile.outputs);
  assert.deepEqual(
    out!.imports.filter((i) => !i.path.startsWith('node:')).map((i) => i.path),
    [],
    'it needs a package',
  );
  // finding the serve and starting it, and nothing else of MOGA's work
  const light = ['ops/home.ts', 'ops/process-lock.ts', 'ops/shared-serve.ts', 'ops/write-atomic.ts'];
  assert.deepEqual(
    Object.keys(r.metafile.inputs).filter((f) => !f.startsWith('core/') && !f.startsWith('mcp/') && !light.includes(f)),
    [],
    'the forwarder loads more than it needs',
  );
  for (const f of ['mcp/server.ts', 'mcp/door.ts']) assert.ok(!(f in r.metafile.inputs), f);
});
