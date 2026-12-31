// The test lists (test/lists/*.txt, run by scripts/tests.ts): every test file under test/ is in exactly one, each
// line names a file that is there, and each list is sorted, so a new test is never left out of every run.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import os from 'node:os';
import fs from 'node:fs';
import path from 'node:path';
import { parse as parseYaml } from 'yaml';
import { FAST_GROUPS, fastGroup, LISTS, testArgs, testFiles, type List } from '../scripts/tests.ts';
import { listed, part } from '../scripts/studio-ui.ts';

const REPO = path.resolve(import.meta.dirname, '..');
const lists = Object.keys(LISTS) as List[];

test('the CI groups run every fast test file exactly once', () => {
  const walks = fastGroup('monkey');
  for (const file of ['tsx-sync-monkey', 'tsx-ops-monkey', 'tsx-tracks-monkey', 'convert-monkey', 'monkey-cloud', 'convert-space'])
    assert.ok(walks.includes(`test/${file}.test.ts`), file);
  const [first, second] = [fastGroup('other-1'), fastGroup('other-2')];
  assert.ok([...first, ...second].includes('test/tsx-move-base.test.ts'));
  assert.ok(Math.abs(first.length - second.length) <= 1, `${first.length} and ${second.length} files`);
  assert.deepEqual([...walks, ...first, ...second].sort(), testFiles('fast'));
  assert.throws(() => fastGroup('unknown'));
});

test('CI starts every fast group, and format, lint and types run in exactly one', () => {
  const { jobs } = parseYaml(fs.readFileSync(path.join(REPO, '.github/workflows/ci.yml'), 'utf8')) as {
    jobs: Record<string, { needs: string[]; 'timeout-minutes'?: number; strategy?: { matrix: Record<string, unknown> }; steps: { run?: string }[] }>;
  };
  const { matrix } = jobs.fast!.strategy!;
  assert.deepEqual(matrix.group, [...FAST_GROUPS]);
  assert.equal(jobs.fast!['timeout-minutes'], 10);
  const runs = jobs.fast!.steps.map((s) => s.run ?? '').filter((r) => /\bcheck:fast\b/.test(r));
  assert.deepEqual(runs, ["pnpm ${{ matrix.group == 'other-1' && 'check:fast' || 'test' }}"]);
  // the required check waits for the whole matrix
  assert.deepEqual(jobs.check!.needs, ['changes', 'fast']);
  assert.ok(jobs.check!.steps.some((s) => s.run === 'test "${{ needs.fast.result }}" = success'));
});

test("every interface test of the Studio is on one list: CI's, or the ones run by hand", () => {
  const ci = listed('studio/test/ci.txt');
  const byHand = listed('studio/test/by-hand.txt');
  for (const l of [ci, byHand]) assert.deepEqual(l, [...l].sort(), 'sorted');
  const files = fs.readdirSync(path.join(REPO, 'studio/test')).filter((f) => f.endsWith('.test.tsx'));
  assert.deepEqual([...ci, ...byHand].sort(), files.map((f) => `studio/test/${f}`).sort());
  // CI's runners take the whole list between them
  assert.deepEqual(['1/3', '2/3', '3/3'].flatMap((k) => part(ci, k)).sort(), ci);
  const { jobs } = parseYaml(fs.readFileSync(path.join(REPO, '.github/workflows/ci.yml'), 'utf8')) as {
    jobs: { 'studio-ui': { strategy: { matrix: { part: string[] } } } };
  };
  const parts = jobs['studio-ui'].strategy.matrix.part;
  assert.deepEqual(
    parts,
    parts.map((_, i) => `${i + 1}/${parts.length}`),
  );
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
  // a test that hangs is named and failed, not cancelled with its job
  for (const list of ['fast', 'render', 'web'] as const)
    assert.ok(
      testArgs(list).some((a) => /^--test-timeout=[1-9]/.test(a)),
      list,
    );
  assert.deepEqual(
    testArgs('fast', ['test/ops.test.ts']).filter((a) => a.endsWith('.test.ts')),
    ['test/ops.test.ts'],
  );
});

test('pre-push retries the entry file of a wrapped failure and falls back to the full list on an incomplete report', async (t) => {
  const { spawnSync } = await import('node:child_process');
  const { retryPlan, retryBatches } = await import('../scripts/check-report.ts');
  const retryFiles = (report: string, entries: string[], code: number) => retryPlan(report, entries, code).pending;
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'check-report-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const report = path.join(dir, 'report.json');
  fs.writeFileSync(path.join(dir, 'helper.mjs'), "import {test} from 'node:test'; export const wrap = () => test('wrapped', () => { throw Error('bad') });");
  fs.writeFileSync(path.join(dir, 'entry.mjs'), "import {wrap} from './helper.mjs'; wrap();");
  fs.writeFileSync(path.join(dir, 'other.mjs'), "import {test} from 'node:test'; test('ok', () => {});");
  const entries = ['entry.mjs', 'other.mjs'];
  const flags = ['--test-force-exit', '--test-concurrency=1', '--test-timeout=5000'];
  const run = (files: string[], options = flags) =>
    spawnSync(
      process.execPath,
      [
        '--test',
        ...options,
        '--test-reporter=' + new URL('../scripts/check-report.ts', import.meta.url).href,
        '--test-reporter-destination=' + report,
        ...files,
      ],
      { cwd: dir, windowsHide: true, timeout: 15000, env: { ...process.env, NODE_TEST_CONTEXT: undefined }, encoding: 'utf8' },
    );
  const first = run(entries);
  assert.equal(first.status, 1, first.stderr);
  const failed = retryFiles(report, entries, first.status);
  assert.deepEqual(failed, ['entry.mjs']);
  assert.deepEqual(retryBatches(retryPlan(report, entries, first.status), flags), [{ files: failed, flags }]);
  assert.equal(run(failed).status, 1);
  assert.deepEqual(retryFiles(report, entries, 1), entries);
  assert.equal(run(['other.mjs']).status, 0);
  assert.deepEqual(retryFiles(report, entries, 0), ['entry.mjs']);
  assert.deepEqual(retryFiles(report, ['other.mjs'], 0), []);
  assert.deepEqual(retryFiles(report, ['other.mjs'], 1), ['other.mjs']);
  // each test that finishes is said while its file still runs, and changes nothing about which files are run again
  assert.match(fs.readFileSync(report, 'utf8'), /^1\n/);
  // Reproduce a child exiting successfully in the middle of a synchronous burst, independent of pipe capacity.
  const burst = (stop: number) =>
    fs.writeFileSync(
      path.join(dir, 'sync.mjs'),
      `
    import { test } from 'node:test';
    for (let i = 0; i < 67; i++) test('sync ' + i, () => {
      if (i === ${stop} && process.execArgv.includes('--test-force-exit')) process.exit(0);
    });
  `,
    );
  // The first run of #2300 printed 65 of 67 names, its forced retry only 40.
  burst(65);
  const mixed = [...entries, 'sync.mjs'];
  assert.equal(run(mixed).status, 1);
  const batches = retryBatches(retryPlan(report, mixed, 1), flags);
  assert.deepEqual(batches, [
    { files: ['entry.mjs'], flags },
    { files: ['sync.mjs'], flags: flags.slice(1) },
  ]);
  // A real failure in the forced batch must still fail the retry.
  const persistent = run(batches[0]!.files, batches[0]!.flags);
  assert.equal(persistent.status, 1, persistent.stderr);
  assert.deepEqual(retryFiles(report, batches[0]!.files, 1), ['entry.mjs']);
  // A failed process that no file's failure explains: any of them may have failed it.
  fs.writeFileSync(report, '["entry.mjs",true]\n["other.mjs",true]\nnull\n');
  assert.deepEqual(retryPlan(report, mixed, 1), { pending: mixed, drain: ['sync.mjs'] });
  burst(40);
  // A file with a live handle must still finish in the forced batch.
  fs.writeFileSync(
    path.join(dir, 'entry.mjs'),
    "import {test} from 'node:test'; import fs from 'node:fs'; test('ok', () => { fs.writeFileSync('pid', String(process.pid)); setTimeout(() => process.exit(1), 500); });",
  );
  assert.equal(run(mixed).status, 0);
  assert.deepEqual(retryFiles(report, mixed, 0), ['sync.mjs']);
  for (const batch of batches) {
    const result = run(batch.files, batch.flags);
    assert.equal(result.status, 0, result.stderr);
    assert.deepEqual(retryFiles(report, batch.files, result.status), []);
  }
  assert.ok(
    fs
      .readFileSync(report, 'utf8')
      .split('\n')
      .filter((line) => line === '1').length >= 67,
  );
  const released = () => assert.throws(() => process.kill(Number(fs.readFileSync(path.join(dir, 'pid'), 'utf8')), 0), { code: 'ESRCH' });
  released();
  // Without force-exit the timer fires. Its late failure must reach the parent.
  fs.unlinkSync(path.join(dir, 'pid'));
  const hung = run(['entry.mjs'], flags.slice(1));
  assert.equal(hung.status, 1, hung.stderr);
  released();
  // A natural-exit retry still has the file timeout and must release its worker.
  fs.unlinkSync(path.join(dir, 'pid'));
  fs.writeFileSync(
    path.join(dir, 'entry.mjs'),
    `
    import {test} from 'node:test';
    import fs from 'node:fs';
    test('blocked', (t) => {
      fs.writeFileSync('pid', String(process.pid));
      const timer = setInterval(() => {}, 1000);
      t.after(() => clearInterval(timer));
      return new Promise(() => {});
    });
  `,
  );
  const timeout = run(['entry.mjs'], ['--test-concurrency=1', '--test-timeout=2000']);
  assert.ifError(timeout.error);
  assert.equal(timeout.status, 1, timeout.stderr);
  assert.deepEqual(retryFiles(report, ['entry.mjs'], 1), ['entry.mjs']);
  released();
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

test(
  'a test that blocks its process is ended at the limit, named with what it waited for, and the others go on',
  { skip: process.platform === 'win32' && 'its programs are shell commands' },
  () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'blocked-'));
    const file = (name: string, body: string) => {
      fs.writeFileSync(
        path.join(dir, name),
        `import { test } from 'node:test';\nimport assert from 'node:assert/strict';\nimport { spawnSync } from 'node:child_process';\n${body}`,
      );
      return path.join(dir, name);
    };
    const files = [
      file(
        'waits.test.mjs',
        `test('waits for a program', () => assert.equal(spawnSync('sh', ['-c', 'sleep 71; true']).status, 0));\ntest('goes on after it', () => {});`,
      ),
      file('unread.test.mjs', `test('reads no status', () => { spawnSync('sleep', ['72']); });`),
      file('loops.test.mjs', `test('never returns', () => { for (;;); });`),
      file('fine.test.mjs', `test('is not touched', () => {});`),
    ];
    const { NODE_TEST_CONTEXT: _, ...env } = process.env;
    const r = spawnSync(process.execPath, testArgs('fast', ['--test-timeout=2000', '--test-reporter=tap', ...files]), {
      cwd: REPO,
      env,
      encoding: 'utf8',
      timeout: 60_000,
    });
    assert.equal(r.status, 1, r.stderr);
    const failed = (name: string) => assert.match(r.stdout, new RegExp(`^\\s*not ok \\d+ - .*${name}`, 'm'));
    const passed = (name: string) => assert.match(r.stdout, new RegExp(`^\\s*ok \\d+ - ${name}`, 'm'));
    failed('waits for a program');
    passed('goes on after it');
    // it passed for its own test, so its file fails
    failed('unread.test.mjs');
    failed('loops.test.mjs');
    passed('is not touched');
    assert.match(r.stdout, /waits\.test\.mjs: .*sleep 71/);
    // what the file started is ended too, below the shell as well
    assert.doesNotMatch(spawnSync('ps', ['-A', '-o', 'args='], { encoding: 'utf8' }).stdout, /^sleep 7[12]$/m);
  },
);

test('a worker a test starts from a file runs as it does without the watcher, with data and without', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'worker-'));
  fs.writeFileSync(
    path.join(dir, 'worker.mjs'),
    `import { parentPort, workerData } from 'node:worker_threads';\nparentPort.postMessage(workerData ?? 'none');`,
  );
  const file = path.join(dir, 'starts.test.mjs');
  fs.writeFileSync(
    file,
    `import { test } from 'node:test';
    import assert from 'node:assert/strict';
    import { once } from 'node:events';
    import { Worker } from 'node:worker_threads';
    for (const data of [{ mine: 1 }, undefined])
      test('worker ' + typeof data, async () => {
        const worker = new Worker(new URL('./worker.mjs', import.meta.url), { workerData: data });
        const [[said], [code]] = await Promise.all([once(worker, 'message'), once(worker, 'exit')]);
        assert.deepEqual([said, code], [data ?? 'none', 0]);
      });`,
  );
  const { NODE_TEST_CONTEXT: _, ...env } = process.env;
  const r = spawnSync(process.execPath, testArgs('fast', ['--test-reporter=tap', file]), { cwd: REPO, env, encoding: 'utf8', timeout: 60_000 });
  assert.equal(r.status, 0, r.stdout + r.stderr);
});
