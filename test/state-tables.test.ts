// A state machine as a table (core/machine.ts) and the design lint's state/table (scripts/state-tables.ts): a move
// the table does not have throws, said one way; a value told apart by `s` keeps its table and moves through machine().
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { machine } from '../core/machine.ts';
import { checkStateTables } from '../scripts/state-tables.ts';

test('a move in the table passes; one not in it is said and throws', () => {
  const said: string[] = [];
  const m = machine('door', { shut: ['open'], open: ['shut', 'open'] }, (s) => said.push(s));
  m.move('shut', 'open');
  assert.ok(m.can('open', 'open'));
  assert.throws(() => m.move('shut', 'shut', 'front'), /door \(front\): cannot go from shut to shut/);
  assert.deepEqual(said, ['door (front): cannot go from shut to shut']);
});

const lint = (files: Record<string, string>) =>
  checkStateTables(Object.entries(files).map(([rel, text]) => ({ rel, text }))).map((f) => `${f.file}:${f.line} ${f.message}`);

test('a value told apart by s keeps a table through machine(); refusing a move by hand is not one', () => {
  assert.deepEqual(
    lint({
      'ops/a.ts': "export type Door = { s: 'shut' } | { s: 'open'; by: string };\n",
      'ops/b.ts':
        "import { machine } from '../core/machine.ts';\nexport type Door = { s: 'shut' } | { s: 'open' };\nconst m = machine('door', { shut: ['open'], open: ['shut'] });\n",
      'ops/c.ts': 'export const go = (a: string, b: string) => {\n  throw new Error(`door: cannot go from ${a} to ${b}`);\n};\n',
      'ops/d.ts': "export type Mixed = { s: 'a' } | { kind: 'b' };\n",
    }),
    ['ops/a.ts:1 Door moves through states with no table', 'ops/c.ts:2 a move between states is refused by hand'],
  );
});
