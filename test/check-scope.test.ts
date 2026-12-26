// What `pnpm check` runs for a change (scripts/check-scope.ts): only a test nothing else uses, or a benchmark only
// benchmarks use, runs less than before, and anything the rules do not know runs everything.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { reaches, reachesUi, SKIP } from '../scripts/changes.ts';
import { checkout, checkScope, TREE_CHECKS, type World } from '../scripts/check-scope.ts';
import { testFiles } from '../scripts/tests.ts';

const REPO = path.resolve(import.meta.dirname, '..');
const here = checkout();
const FAST = 'test/lists/fast.txt';
const WEB = 'test/lists/web.txt';

/** This checkout after a change: files written (null: removed), and what the two lists held before. */
function changed(write: Record<string, string | null> = {}, was: Partial<World['base']> = {}): World {
  const text = (list: string, or: string[]) => write[list]?.split('\n').filter(Boolean) ?? or;
  return {
    now: { fast: text(FAST, here.now.fast), web: text(WEB, here.now.web) },
    base: { fast: here.now.fast, web: here.now.web, ...was },
    exists: (f) => (f in write ? write[f] !== null : here.exists(f)),
    grep: (word) => [
      ...(here.grep(word) ?? []).filter((m) => !(m.file in write)),
      ...Object.entries(write).flatMap(([file, body]) => (body ?? '').split('\n').flatMap((line) => (line.includes(word) ? [{ file, text: line }] : []))),
    ],
  };
}
const list = (files: string[], ...more: string[]) => [...files, ...more].sort().join('\n');
const without = (files: string[], ...gone: string[]) => files.filter((f) => !gone.includes(f));
/** The fast tests a change runs beside the ones every run has, or all of them. */
function runs(files: string[] | null, world: World = changed()) {
  const s = checkScope(files, world);
  if (s.narrowed) for (const f of TREE_CHECKS) assert.ok(s.fast.includes(f), f);
  const fast = s.narrowed ? s.fast.filter((f) => !TREE_CHECKS.includes(f)) : s.fast.length ? 'all' : 'none';
  if (fast === 'all') assert.deepEqual(s.fast, world.now.fast);
  return { fast, render: s.render, ui: s.ui };
}
const ALL = { fast: 'all', render: true, ui: true };
const only = (...fast: string[]) => ({ fast, render: false, ui: false });
const SYNC = 'test/cloud-sync.test.ts';
const NEW = 'test/brand-new.test.ts';
const body = "import { test } from 'node:test';";

test('a change to one test nothing else uses runs that test and the ones that read the test tree', () => {
  assert.deepEqual(runs([SYNC]), only(SYNC));
  assert.deepEqual(runs([SYNC, 'docs/decisions/hub.md', 'README.md']), only(SYNC));
  assert.deepEqual(runs([SYNC, 'test/branches.test.ts']), only('test/branches.test.ts', SYNC));
  assert.ok(!checkScope([SYNC], here).fast.includes('test/tsx-ops-monkey.test.ts'), 'the walk over the operations is not reached');
});

// the benchmark change as it was made (3fabfaab1 on f145a7b79)
const PLAYBACK = {
  'scripts/bench-playback.ts': 'export const observePlayback = 1, playbackMetrics = 2;',
  'scripts/bench-windows.ts': 'export const memory = 1;',
  'scripts/bench.ts':
    "import { observePlayback, playbackMetrics } from './bench-playback.ts';\nconst windows = process.platform === 'win32' ? await import('./bench-windows.ts') : undefined;",
  'test/bench-playback.test.ts':
    "import { playbackMetrics } from '../scripts/bench-playback.ts';\n  const { memory } = await import('../scripts/bench-windows.ts');",
  'test/web-bench-playback.test.ts': "import { observePlayback, playbackMetrics } from '../scripts/bench-playback.ts';",
  [FAST]: list(here.now.fast, 'test/bench-playback.test.ts'),
  [WEB]: list(here.now.web, 'test/web-bench-playback.test.ts'),
};

test('a change to benchmarks, with a fast and a web test of them, runs the fast tests but renders nothing', () => {
  const files = Object.keys(PLAYBACK);
  assert.deepEqual(runs(files, changed(PLAYBACK)), { fast: 'all', render: false, ui: false });
  // each user that is not a benchmark brings the renders back
  for (const [by, line] of [
    ['ops/render.ts', "import { memory } from '../scripts/bench-windows.ts';"],
    ['web/src/boot.ts', "await import('../../scripts/bench-playback.ts');"],
    ['scripts/ui-budget.ts', "import { observePlayback } from './bench-playback.ts';"],
    ['test/render.test.ts', "import { playbackMetrics } from '../scripts/bench-playback.ts';"],
    ['test/helpers.ts', "import { playbackMetrics } from '../scripts/bench-playback.ts';"],
    ['test/render.test.ts', "import './bench-playback.test.ts';"],
    ['package.json', '    "ui:check": "node scripts/bench-windows.ts",'],
    ['.github/workflows/ci.yml', '      - run: node scripts/bench-playback.ts'],
    ['.githooks/pre-push', 'node scripts/bench.ts'],
  ])
    assert.deepEqual(runs(files, changed({ ...PLAYBACK, [by!]: line! })), ALL, `${by}: ${line}`);
});

test('a benchmark is told by who uses it, not by its name', () => {
  const bench = { fast: 'all', render: false, ui: false };
  const all = fs.readdirSync(path.join(REPO, 'scripts')).filter((f) => /^bench.*\.ts$/.test(f));
  assert.ok(all.length > 10);
  for (const f of all) assert.deepEqual(runs([`scripts/${f}`]), bench, f);
  // the same words in a comment use nothing; in code they do
  assert.deepEqual(runs(['scripts/bench-key.ts'], changed({ 'ops/a.ts': '// scripts/bench-key.ts measures it' })), bench);
  assert.deepEqual(runs(['scripts/bench-key.ts'], changed({ 'ops/a.ts': "/* why */ import '../scripts/bench-key.ts';" })), ALL);
  assert.deepEqual(runs(['scripts/bench-key.ts'], changed({ 'ops/a.ts': 'const f = `scripts/${"bench-key"}.ts`;' })), ALL);
  // scripts that import each other, one of them a step of the check
  const pair = { 'scripts/bench-a.ts': "import './bench-b.ts';", 'scripts/bench-b.ts': "import './bench-a.ts';" };
  assert.deepEqual(runs(Object.keys(pair), changed(pair)), bench);
  assert.deepEqual(runs(Object.keys(pair), changed({ ...pair, 'scripts/ui-check.ts': "import './bench-a.ts';" })), ALL);
  // benchmarks a desktop check or the test helpers share
  for (const f of ['scripts/baseline.ts', 'scripts/m3e-poster.ts', 'scripts/ui-budget.ts', 'bench/ui-perf.json']) assert.equal(runs([f]).ui, true, f);
  assert.deepEqual(runs(['test/sync-scale.ts']), { fast: 'all', render: true, ui: false });
});

const added = { [NEW]: body, [FAST]: list(here.now.fast, NEW) };
const moved = { [SYNC]: null, [NEW]: body, [FAST]: list(without(here.now.fast, SYNC), NEW) };
// gone before this checkout: scripts/changes.ts reads the lists as they are on disk
const OLD = 'test/old.test.ts';
const old = { fast: [...here.now.fast, OLD] };
const cases: [string, string[] | null, World, ReturnType<typeof runs>][] = [
  ['a new test and its list entry', [NEW, FAST], changed(added), only(NEW)],
  ['a test that names itself to be replayed', ['test/frame-gesture.test.ts'], changed(), only('test/frame-gesture.test.ts')],
  ['a new test no list has', [NEW], changed({ [NEW]: body }), { ...ALL, ui: false }],
  ['a deleted test', [SYNC, FAST], changed({ [SYNC]: null, [FAST]: list(without(here.now.fast, SYNC)) }), only()],
  ['a deleted test still in its list', [SYNC], changed({ [SYNC]: null }), { fast: 'all', render: false, ui: false }],
  ['a deleted test another file still imports', [OLD, FAST], changed({ [OLD]: null, 'test/a.ts': `import './old.test.ts';` }, old), { ...ALL, ui: false }],
  ['a deleted test nothing uses', [OLD, FAST], changed({ [OLD]: null }, old), only()],
  ['a deleted file no list had', [OLD], changed({ [OLD]: null }), { ...ALL, ui: false }],
  ['a renamed test', [SYNC, NEW, FAST], changed(moved), only(NEW)],
  ['a list alone, an entry added', [FAST], changed(added), only(NEW)],
  ['a list alone, only its comment or order', [FAST], changed(), only()],
  ['a list entry that is no test', [FAST], changed({ [FAST]: list(here.now.fast, 'test/helpers.ts') }), { fast: 'all', render: false, ui: false }],
  ['a list entry that is not there', [FAST], changed({ [FAST]: list(here.now.fast, NEW) }), { fast: 'all', render: false, ui: false }],
  ['a list git has no older copy of', [FAST], changed(added, { fast: null }), { fast: 'all', render: false, ui: false }],
  ['the render list', ['test/lists/render.txt'], changed(), { ...ALL, ui: false }],
  ['the manual list', ['test/lists/manual.txt'], changed(), { ...ALL, ui: false }],
  ['a test another test imports', ['test/tsx-migrate.test.ts'], changed(), { fast: 'all', render: false, ui: false }],
  ['the walk over the operations', ['test/tsx-ops-monkey.test.ts'], changed(), { fast: 'all', render: false, ui: false }],
  ['a test the lint runs', ['test/feature-review.test.ts'], changed(), { fast: 'all', render: false, ui: false }],
  [
    'a test something reads by its path',
    [SYNC],
    changed({ 'scripts/x.mjs': `readFileSync('test/cloud-sync.test.ts')` }),
    { fast: 'all', render: false, ui: false },
  ],
  ['a web test', ['test/web-convert-open.test.ts'], changed(), { fast: 'all', render: false, ui: false }],
  ['a web test a render test imports', ['test/web-boot.test.ts'], changed({ 'test/render.test.ts': `import './web-boot.test.ts';` }), { ...ALL, ui: false }],
  ['a render test', ['test/render.test.ts'], changed(), { ...ALL, ui: false }],
  ['the shared helpers', ['test/helpers.ts'], changed(), { ...ALL, ui: false }],
  ['the key walk’s steps', ['test/monkey/domain.ts'], changed(), { ...ALL, ui: false }],
  ['a fixture', ['test/speech-fbank-knf.json'], changed(), { ...ALL, ui: false }],
  ['a test and app code', [SYNC, 'ops/cloud.ts'], changed(), ALL],
  ['a test and the Studio', [SYNC, 'studio/app.tsx'], changed(), { fast: 'all', render: false, ui: true }],
  ['the check itself', ['scripts/check-scope.ts'], changed(), ALL],
  ['a model and its check', ['formal/sync/Room.tla', 'formal/sync/check.mjs'], changed(), { fast: 'all', render: false, ui: false }],
  ['a model, a test and its list entry', ['formal/sync/Room.tla', NEW, FAST], changed(added), { fast: 'all', render: false, ui: false }],
  ['a model and app code', ['formal/sync/Room.tla', 'ops/cloud.ts'], changed(), ALL],
  ['docs', ['docs/decisions/hub.md', 'README.md'], changed(), { fast: 'none', render: false, ui: false }],
  ['git cannot compare', null, changed(), ALL],
  ['git cannot search', [SYNC], { ...changed(), grep: () => null }, { fast: 'all', render: false, ui: false }],
  ['git cannot search for a benchmark', ['scripts/bench.ts'], { ...changed(), grep: () => null }, ALL],
];
for (const [name, files, world, want] of cases) test(`scope: ${name}`, () => assert.deepEqual(runs(files, world), want));

test('any change with a path the rules do not know runs everything it ran before (seeded)', () => {
  let state = 20261222;
  const rng = () => ((state = (Math.imul(state, 1103515245) + 12345) >>> 0) >>> 8) / 2 ** 24;
  const pick = <T>(from: T[]) => from[Math.floor(rng() * from.length)]!;
  const world = changed({ ...PLAYBACK, ...added, [FAST]: list(here.now.fast, NEW, 'test/bench-playback.test.ts') });
  // each file's users are one search of the repository, so a walk takes some of the lists
  const known = [
    ...Array.from({ length: 40 }, () => pick(here.now.fast)),
    ...here.now.web.slice(0, 4),
    ...Object.keys(PLAYBACK),
    NEW,
    'docs/guide.md',
    'README.md',
    'scripts/bench-tsx.ts',
    'examples/depth/moga.json',
  ];
  const unknown = [
    'new-build-input',
    'scripts/new.ts',
    'scripts/check.ts',
    'package.json',
    'pnpm-lock.yaml',
    'ops/render.ts',
    'core/a.ts',
    'web/src/a.ts',
    'scripts/benches/a.ts',
    'scripts/bench.json',
  ];
  const odd = () => Array.from({ length: 1 + Math.floor(rng() * 12) }, () => pick([...'abz-_./ é'])).join('');
  let narrowed = 0;
  for (let i = 0; i < 400; i++) {
    const files = Array.from({ length: Math.floor(rng() * 5) }, () => pick(known));
    const before = checkScope(files, world);
    if (before.narrowed) narrowed++;
    const path = rng() < 0.5 ? pick(unknown) : `${pick(['', 'ops/', 'runtime/', 'scripts/'])}${odd()}.new`;
    const mixed = [...files];
    mixed.splice(Math.floor(rng() * (files.length + 1)), 0, path);
    const s = checkScope(mixed, world);
    assert.deepEqual({ ...s, fast: s.fast.length }, { fast: world.now.fast.length, narrowed: false, render: true, ui: true }, JSON.stringify(mixed));
    // and a step the older rules skip is never started by these
    assert.ok(!before.render || reaches(files, SKIP.render), JSON.stringify(files));
    assert.ok(!before.ui || reachesUi(files), JSON.stringify(files));
    assert.equal(before.fast.length > 0, reaches(files, SKIP.test), JSON.stringify(files));
  }
  assert.ok(narrowed > 20, `only ${narrowed} of the changes were narrowed`);
});

test('every fast test that reads the test files or the rules is one a narrowed run always has', () => {
  // a path built from a test's name, a folder or list of tests, or the scripts that read them
  const reads = /['"`]\.test\.tsx?['"`)]|test\/lists|from '\.\.\/scripts\/(?:tests|changes|check|check-(?:plan|report|scope)|scene-ci)\.ts'|join\(REPO, 'test'/;
  const code = (f: string) =>
    fs
      .readFileSync(path.join(REPO, f), 'utf8')
      .split('\n')
      .filter((l) => !l.trim().startsWith('//'))
      .join('\n');
  assert.deepEqual(
    testFiles('fast').filter((f) => reads.test(code(f))),
    TREE_CHECKS,
  );
});

test('no render test, and nothing it runs, loads a file of formal/', () => {
  const loads = (here.grep('formal/') ?? []).filter(
    (m) => !/^(?:formal|docs|\.github)\/|\.md$/.test(m.file) && /(?:from|import|import\(|URL\(|join\(|readFile\w*\()\s*['"`][^'"`]*formal\//.test(m.text),
  );
  const fast = new Set(testFiles('fast'));
  assert.deepEqual(
    loads.filter((m) => !fast.has(m.file)).map((m) => `${m.file}: ${m.text.trim()}`),
    [],
  );
});

test('nothing but a person runs a benchmark command of package.json', () => {
  const runs = (here.grep('bench') ?? []).filter((m) => !/\.md$|^docs\//.test(m.file) && /\b(?:pnpm|npm|yarn)(?: run)? bench\b/.test(m.text));
  assert.deepEqual(
    runs.filter((m) => !/^\s*(?:\/\/|\*)/.test(m.text)).map((m) => `${m.file}: ${m.text.trim()}`),
    [],
  );
});
