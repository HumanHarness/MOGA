// A conversation inside MOGA edits a composition as its file (issue #1856): what it can call is pinned in
// design/agent-tools.json, which may only shrink. A new feature reaches the agent through the compiler's errors, lint,
// search and the guides (skills), not a tool of its own; adding one is the person's decision, after an A/B bench
// shows it does better than editing the file.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { registry } from '../ops/registry.ts';
import { FILE_TOOLS } from '../agent/files.ts';
import { toolset } from '../agent/toolset.ts';

const pinned = JSON.parse(fs.readFileSync(path.join(import.meta.dirname, '../design/agent-tools.json'), 'utf8')) as {
  sent: string[];
  loadable: string[];
  approved: Record<string, string>;
};

test('a conversation inside MOGA calls only the tools pinned in design/agent-tools.json, and the list only shrinks', () => {
  const all = [...registry.operations.map((o) => ({ name: o.name, description: o.description, inputSchema: o.input })), ...FILE_TOOLS];
  const s = toolset(all);
  const sent = s.functions().map((f) => f.function.name);
  const loadable = registry.operations.map((o) => o.name).filter((n) => s.has(n) && !sent.includes(n));
  const rule =
    "a conversation edits the composition's file: make the compiler's errors, lint, search or a guide (skills/) say what the agent needs instead of adding a tool; a new one goes in approved with why, once an A/B bench shows it does better and the person agrees (AGENTS.md, Conversations). An operation only the person or the app uses goes in STUDIO_ONLY or APP_ONLY (agent/toolset.ts)";
  // a tool the bench showed does better than editing the file, which the person agreed to, says why in approved
  for (const [name, why] of Object.entries(pinned.approved)) assert.ok(why.trim().length > 20, `approved ${name} needs its reason`);
  const known = (n: string, list: string[]) => list.includes(n) || n in pinned.approved;
  const added = [...sent.filter((n) => !known(n, pinned.sent)), ...loadable.filter((n) => !known(n, pinned.loadable))];
  assert.deepEqual(added, [], `new agent tools ${added.join(', ')}: ${rule}`);
  // one taken away comes off the list too, so it cannot come back unasked
  const gone = [...pinned.sent.filter((n) => !sent.includes(n)), ...pinned.loadable.filter((n) => !loadable.includes(n))];
  assert.deepEqual(gone, [], `take ${gone.join(', ')} off design/agent-tools.json`);
});
