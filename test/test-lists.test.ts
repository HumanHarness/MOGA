// The test lists (test/lists/*.txt, run by scripts/tests.ts): every test file under test/ is in exactly one, each
// line names a file that is there, and each list is sorted, so a new test is never left out of every run.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fastGroup, LISTS, testArgs, testFiles, type List } from '../scripts/tests.ts';

const REPO = path.resolve(import.meta.dirname, '..');
const lists = Object.keys(LISTS) as List[];

test('the two CI groups run every fast test file exactly once', () => {
  const walks = fastGroup('monkey');
  assert.equal(walks.length, 4);
  assert.deepEqual([...walks, ...fastGroup('other')].sort(), testFiles('fast'));
  assert.throws(() => fastGroup('unknown'));
});

test('every test file is in exactly one list', () => {
  const where = new Map<string, List[]>();
  for (const l of lists) for (const f of testFiles(l)) where.set(f, [...(where.get(f) ?? []), l]);
  const files = fs
    .readdirSync(path.join(REPO, 'test'))
    .filter((f) => f.endsWith('.test.ts'))
    .map((f) => `test/${f}`);
  assert.deepEqual(
    files.filter((f) => !where.has(f)),
    [],
    'not in any list in test/lists/',
  );
  assert.deepEqual(
    [...where].filter(([, ls]) => ls.length > 1),
    [],
    'in more than one list',
  );
  assert.deepEqual(
    [...where.keys()].filter((f) => !files.includes(f)),
    [],
    'listed but not there',
  );
});

test('each list is sorted', () => {
  for (const l of lists) assert.deepEqual(testFiles(l), testFiles(l).toSorted(), `test/lists/${l}.txt`);
});

test('a list runs with its own flags, and named files alone', () => {
  assert.ok(testArgs('render').includes('--test-timeout=300000'));
  assert.ok(!testArgs('fast').some((a) => a.startsWith('--test-timeout')));
  assert.deepEqual(
    testArgs('fast', ['test/ops.test.ts']).filter((a) => a.endsWith('.test.ts')),
    ['test/ops.test.ts'],
  );
});
