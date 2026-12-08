// What a change since main reaches, so `pnpm check` (scripts/check.ts) and scene CI skip what it cannot break. Each rule
// lists the paths that cannot change a step's result; a change outside them runs the step.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { testFiles } from './tests.ts';

const REPO = path.resolve(import.meta.dirname, '..');

/** Files changed since the merge-base with origin/main, uncommitted and untracked included; null when git cannot say. */
export function changedFiles(): string[] | null {
  const git = (...a: string[]) => execFileSync('git', a, { cwd: REPO, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
  try {
    const base = git('merge-base', 'HEAD', 'origin/main');
    return [...git('diff', '--name-only', base).split('\n'), ...git('ls-files', '--others', '--exclude-standard').split('\n')].filter(Boolean);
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

/** What the Studio's UI performance check (scripts/ui-check.ts) reaches: what the web Studio is built from and draws
 * with, the sample project it opens, and the checks themselves. */
export const UI = [/^studio\//, /^web\//, /^runtime\//, /^core\//, /^ops\//, /^examples\/sample\//, /^bench\/ui-perf\.json$/, /^scripts\/ui-/];
/** Whether a change to these files reaches the UI performance check (null: git cannot say, so yes). */
export const reachesUi = (files: string[] | null) => files === null || files.some((f) => UI.some((r) => r.test(f)));

/** Whether a change to these files can change the step's result (null: git cannot say, so yes). */
export const reaches = (files: string[] | null, skip: { test: (f: string) => boolean }[]) => files === null || files.some((f) => !skip.some((r) => r.test(f)));
