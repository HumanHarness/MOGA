// The test lists (test/lists/*.txt, run by scripts/tests.ts): every test file under test/ is in exactly one, each
// line names a file that is there, and each list is sorted, so a new test is never left out of every run.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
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

test('pre-push retries the entry file of a wrapped failure and falls back to the full list on an incomplete report', async () => {
  const { spawnSync } = await import('node:child_process');
  const { retryFiles } = await import('../scripts/check-report.ts');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'check-report-'));
  const report = path.join(dir, 'report.json');
  fs.writeFileSync(path.join(dir, 'helper.mjs'), "import {test} from 'node:test'; export const wrap = () => test('wrapped', () => { throw Error('bad') });");
  fs.writeFileSync(path.join(dir, 'entry.mjs'), "import {wrap} from './helper.mjs'; wrap();");
  fs.writeFileSync(path.join(dir, 'other.mjs'), "import {test} from 'node:test'; test('ok', () => {});");
  const entries = ['entry.mjs', 'other.mjs'];
  const run = (files: string[]) =>
    spawnSync(
      process.execPath,
      [
        '--test',
        '--test-force-exit',
        '--test-reporter=' + new URL('../scripts/check-report.ts', import.meta.url).href,
        '--test-reporter-destination=' + report,
        ...files,
      ],
      { cwd: dir, env: { ...process.env, NODE_TEST_CONTEXT: undefined }, encoding: 'utf8' },
    );
  const first = run(entries);
  assert.equal(first.status, 1, first.stderr);
  const failed = retryFiles(report, entries, first.status);
  assert.deepEqual(failed, ['entry.mjs']);
  assert.equal(run(failed).status, 1);
  assert.deepEqual(retryFiles(report, entries, 1), entries);
  assert.equal(run(['other.mjs']).status, 0);
  assert.deepEqual(retryFiles(report, entries, 0), ['entry.mjs']);
  assert.deepEqual(retryFiles(report, ['other.mjs'], 0), []);
  assert.deepEqual(retryFiles(report, ['other.mjs'], 1), ['other.mjs']);
  // each test that finishes is said while its file still runs, and changes nothing about which files are run again
  assert.match(fs.readFileSync(report, 'utf8'), /^1\n/);
  fs.writeFileSync(report, '{');
  assert.deepEqual(retryFiles(report, entries, 0), entries);
  assert.deepEqual(retryFiles(report, entries, 1), entries);
});

test('only finished tests buy time for a busy suite and the deadline is bounded', async () => {
  const { remaining } = await import('../scripts/check-report.ts');
  assert.equal(remaining(0, 10, 0, 10), 0);
  assert.equal(remaining(0, 10, 8, 10), 8);
  assert.equal(remaining(0, 18, 8, 10), 0);
  assert.equal(remaining(0, 30, 29, 10), 0);
});
