// Every operation a person sees named in the Studio has words in every language the Studio speaks (issue 1820): one an
// agent can call titles its card in the chat (tool.<name>, studio/locales/tool.yml, calls.tsx toolName), and one that
// makes a commit names that version in the history, an undo notice and the list of what an agent changed (op.<name>,
// studio/locales/op.yml, history.tsx opName). A new operation without them shows as `edit_elements` to a person.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { parse } from 'yaml';
import { OPERATIONS } from '../ops/registry.ts';
import { STUDIO_ONLY } from '../agent/toolset.ts';

const words = (file: string) => parse(fs.readFileSync(new URL(`../studio/locales/${file}.yml`, import.meta.url), 'utf8')) as Record<string, unknown>;

test('an operation an agent can call has a title for its card', () => {
  const tool = words('tool');
  const missing = OPERATIONS.filter((o) => !STUDIO_ONLY.has(o.name) && !tool[`tool.${o.name}`]).map((o) => o.name);
  assert.deepEqual(missing, []);
});

test('an operation that makes a commit names that version', () => {
  const op = words('op');
  const missing = OPERATIONS.filter((o) => o.mutates && !op[`op.${o.name}`]).map((o) => o.name);
  assert.deepEqual(missing, []);
});
