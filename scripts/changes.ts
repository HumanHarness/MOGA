// What a change since main reaches, so `pnpm check` (scripts/check.ts) and scene CI skip what it cannot break. Each rule
// lists the paths that cannot change a step's result; a change outside them runs the step.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { testFiles } from './tests.ts';

const REPO = path.resolve(import.meta.dirname, '..');

/** Local checks include the working tree. CI passes the base of the tested merge or push and compares commits. */
export function changedFiles(ciBase?: string): string[] | null {
  const git = (...args: string[]) => execFileSync('git', args, { cwd: REPO, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
  try {
    const base = ciBase ?? git('merge-base', 'HEAD', 'origin/main').trim();
    // Keep both sides of renames and preserve filenames containing whitespace.
    const tracked = git('diff', '--no-renames', '--name-only', '-z', base, ...(ciBase === undefined ? [] : ['HEAD']), '--');
    const untracked = ciBase === undefined ? git('ls-files', '--others', '--exclude-standard', '-z') : '';
    return (tracked + untracked).split('\0').filter(Boolean);
  } catch {
    return null;
  }
}

// prose for people and agents, and the hooks and workflows that run the checks (docs/design.md is read by the lint,
// which always runs)
const PROSE = [/^docs\//, /^[^/]+\.md$/, /^\.github\//, /^\.githooks\//];
// the fast test files, as `pnpm test` lists them (a render test, test/helpers.ts or test/slow-test.ts runs the render tests)
const FAST_TESTS = new Set(testFiles('fast'));
const fastTest = { test: (f: string) => FAST_TESTS.has(f) };

// the example projects the render tests copy (tmpProject, examples/tobs by default): a change to any other example
// reaches scene CI and the fast tests, not the render tests
const RENDER_TESTS = testFiles('render');
const RENDERED = new Set([
  'tobs',
  ...RENDER_TESTS.flatMap((f) => [...fs.readFileSync(path.join(REPO, f), 'utf8').matchAll(/tmpProject\('([^']+)'\)/g)].map((m) => m[1])),
]);
const otherExample = {
  test: (f: string) => {
    const m = /^examples\/([^/]+)\//.exec(f);
    return m !== null && !RENDERED.has(m[1]);
  },
};

export const SKIP = {
  /** the fast tests (`pnpm test`) */
  test: PROSE,
  /** the render tests (`pnpm test:render`): the Studio and the Hub are not loaded by them (web/ is: test/web-ime.test.ts) */
  render: [...PROSE, /^studio\//, /^hub\//, /^bench\//, fastTest, otherExample],
};

// Unknown paths may feed the web build, the fixtures or the check itself. Skip only known unrelated files.
const NO_UI = [/^docs\//, /^[^/]+\.md$/, /^test\//, /^formal\//, /^bench\/native-render\//];
export const reachesUi = (files: string[] | null) => reaches(files, NO_UI);
export const reachesCi = (files: string[] | null) => reaches(files, [/^docs\/(?!design\.md$)/, /^[^/]+\.md$/]);
// what the live-sync model (formal/sync/Room.tla, `pnpm verify:sync`) stands for: the model itself, the copy and the room
const SYNC = [
  /^formal\/sync\//,
  /^\.github\/workflows\/ci\.yml$/,
  /^scripts\/changes\.ts$/,
  /^formal\/tlc\.mjs$/,
  /^ops\/live-/,
  /^ops\/write-signal\.ts$/,
  /^ops\/sync-/,
  /^hub\/room/,
];
export const reachesSync = (files: string[] | null) => files === null || files.some((f) => SYNC.some((r) => r.test(f)));

/** Whether a change to these files can change the step's result (null: git cannot say, so yes). */
export const reaches = (files: string[] | null, skip: { test: (f: string) => boolean }[]) => files === null || files.some((f) => !skip.some((r) => r.test(f)));

if (import.meta.main) {
  const files = changedFiles(process.argv[2]);
  if (files === null) console.error('Cannot compare revisions; running all CI checks.');
  console.log(`ci=${reachesCi(files)}\nui=${reachesUi(files)}\nsync=${reachesSync(files)}`);
}
