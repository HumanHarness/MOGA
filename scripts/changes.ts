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
// The engine's Rust and its browser build (the ci.yml `engine` job): the crate, its web check, the engine worker and
// its client, the toolchain, and what runs the job.
const ENGINE = [
  /^engine\//,
  /^runtime\/engine-(?:serve|worker|client|media)\.ts$/,
  /^rust-toolchain\.toml$/,
  /^\.github\/workflows\/ci\.yml$/,
  /^scripts\/changes\.ts$/,
];
export const reachesEngine = (files: string[] | null) => files === null || files.some((f) => ENGINE.some((r) => r.test(f)));
// The formal models (formal/<name>, `pnpm verify:<name>`) a change reaches: its own folder, TLC's runner, a file of the
// code it names (formal/<name>'s files mention the code they stand for, as ops/live-copy.ts), or a changed file that
// names the model (formal/<name>). A model tied to no code either way runs when the Studio may have changed
// (reachesUi): they are the Studio's small models, each a few seconds.
const FORMAL = path.join(REPO, 'formal');
const CODE = /\b(?:agent|app|cli|core|desktop|engine|hub|mcp|ops|runtime|scripts|server|studio|web)\/[\w./-]+\.(?:ts|tsx|mjs|js|rs|swift)\b/g;
/** Each model and the code files it names. */
export function formalModels(): Map<string, Set<string>> {
  const out = new Map<string, Set<string>>();
  for (const d of fs.readdirSync(FORMAL, { withFileTypes: true })) {
    if (!d.isDirectory() || !fs.existsSync(path.join(FORMAL, d.name, 'check.mjs'))) continue;
    const code = new Set<string>();
    for (const f of fs.readdirSync(path.join(FORMAL, d.name), { recursive: true }) as string[]) {
      const abs = path.join(FORMAL, d.name, f);
      if (fs.statSync(abs).isFile()) for (const m of fs.readFileSync(abs, 'utf8').matchAll(CODE)) code.add(m[0]);
    }
    out.set(d.name, code);
  }
  // and the code that names a model
  let named = '';
  try {
    named = execFileSync('git', ['grep', '-l', '-E', '--', 'formal/[a-z][a-z-]*', ':!formal', ':!docs', ':!*.md'], { cwd: REPO, encoding: 'utf8' });
  } catch {
    // none, or git cannot say: the models' own names stand
  }
  for (const f of named.split('\n').filter((f) => CODE_FILE.test(f)))
    for (const m of fs.readFileSync(path.join(REPO, f), 'utf8').matchAll(/\bformal\/([a-z][\w-]*)/g)) out.get(m[1])?.add(f);
  return out;
}
/** The models a change reaches, by name (every one when git cannot say). `read`: a changed file's text, or null when
 * it is gone. */
export function reachesFormal(files: string[] | null, read: (f: string) => string | null = readHere): string[] {
  const models = formalModels();
  const all = [...models.keys()].sort();
  if (files === null || files.some((f) => f === 'formal/tlc.mjs' || f === '.github/workflows/ci.yml' || f === 'scripts/changes.ts')) return all;
  const ui = reachesUi(files);
  const named = new Set<string>();
  for (const f of files) {
    if (f.startsWith('formal/') || !CODE_FILE.test(f)) continue;
    for (const m of (read(f) ?? '').matchAll(/\bformal\/([a-z][\w-]*)/g)) named.add(m[1]);
  }
  return all.filter((n) => {
    const code = models.get(n)!;
    return files.some((f) => f.startsWith(`formal/${n}/`) || code.has(f)) || named.has(n) || (code.size === 0 && ui);
  });
}
const CODE_FILE = /\.(?:ts|tsx|mjs|js|rs|swift)$/;
const readHere = (f: string) => {
  try {
    return fs.readFileSync(path.join(REPO, f), 'utf8');
  } catch {
    return null;
  }
};

/** Whether a change to these files can change the step's result (null: git cannot say, so yes). */
export const reaches = (files: string[] | null, skip: { test: (f: string) => boolean }[]) => files === null || files.some((f) => !skip.some((r) => r.test(f)));

if (import.meta.main) {
  const files = changedFiles(process.argv[2]);
  if (files === null) console.error('Cannot compare revisions; running all CI checks.');
  console.log(`ci=${reachesCi(files)}\nengine=${reachesEngine(files)}\nui=${reachesUi(files)}\nformal=${JSON.stringify(reachesFormal(files))}`);
}
