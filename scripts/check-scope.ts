// How far a change goes into the test suites of `pnpm check` (scripts/check.ts), beyond the paths scripts/changes.ts
// lists. Two kinds of file are followed by who refers to them: a test file nothing else uses runs alone, and a
// benchmark no app code or check uses starts no render test and no UI check. Whatever is not proven alone runs
// everything. Only the pre-push check asks: GitHub CI runs the whole fast list.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { localBase, reaches, reachesUi, SKIP } from './changes.ts';
import { parseList, testFiles } from './tests.ts';

const REPO = path.resolve(import.meta.dirname, '..');

/** The fast tests that read the test files, their lists or these rules, so any change under test/ can fail them. A
 * narrowed run always has them. test/check-scope.test.ts fails when another test starts to read the tree. */
export const TREE_CHECKS = ['test/check-scope.test.ts', 'test/feature-review.test.ts', 'test/scene-ci.test.ts', 'test/test-lists.test.ts'];

export type Mention = { file: string; text: string };
type Followed = 'fast' | 'web';
/** What the rules ask of the checkout. */
export type World = {
  /** The entries of a list now, and at the commit the change grew from (null: git cannot say). */
  now: Record<Followed, string[]>;
  base: Record<Followed, string[] | null>;
  exists: (file: string) => boolean;
  /** Every line of the repository with this text (null: git cannot say). */
  grep: (text: string) => Mention[] | null;
};

export type Scope = { /** the fast tests to run */ fast: string[]; /** fewer than the whole list */ narrowed: boolean; render: boolean; ui: boolean };

const TEST = /^test\/[\w-]+\.test\.ts$/;
const BENCH = /^scripts\/bench[\w-]*\.ts$/;
const SCRIPT = /^scripts\/[\w-]+\.ts$/;
const LISTS: Record<string, Followed> = { 'test/lists/fast.txt': 'fast', 'test/lists/web.txt': 'web' };

// what nothing runs or imports from: prose, the lists (TREE_CHECKS read them) and TLA+ models
const INERT = [/\.md$/, /^docs\//, /^test\/lists\//, /^formal\/.*\.(?:tla|cfg)$/];
/** A line that is only a comment. One with code after a closed comment, or before a comment, is not. */
function comment({ file, text }: Mention): boolean {
  const line = text.trim();
  return /\.(?:[cm]?[jt]sx?|rs)$/.test(file) && (line.startsWith('//') || (/^(?:\/\*|\*(?:[ /]|$))/.test(line) && !/\*\/\s*\S/.test(line)));
}

/** The lines that may use `file`: an import, a command, its name in a string. Null when git cannot say. */
function users(file: string, world: World): Mention[] | null {
  const stem = path.posix.basename(file, '.ts');
  const name = stem.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  // `bench` alone is an ordinary word, so a name without a hyphen or a dot counts only as a file
  const used = new RegExp(
    /[-.]/.test(stem) ? `(?<![\\w-])${name}(?![\\w-])(?!\\.tsx)` : `(?<![\\w-])${name}\\.[cm]?[jt]s\\b|(?:scripts|\\.)/${name}(?![\\w./-])`,
  );
  const lines = world.grep(stem);
  return lines && lines.filter((m) => m.file !== file && !INERT.some((r) => r.test(m.file)) && !comment(m) && used.test(m.text));
}

/** The answers for one change, so a file many others lead to is followed once. */
function rules(world: World) {
  const alone = new Map<string, boolean>();
  const bench = new Map<string, boolean>();
  /** No other file uses this test, but for the ones every run has. */
  const unused = (file: string): boolean => {
    if (!alone.has(file)) alone.set(file, users(file, world)?.every((m) => TREE_CHECKS.includes(m.file)) ?? false);
    return alone.get(file)!;
  };
  /** Only benchmarks, scripts run by hand and tests outside the render list lead to this script. */
  const measures = (file: string): boolean => {
    if (!bench.has(file)) {
      // files that import each other are judged by who else uses them
      bench.set(file, true);
      const all = users(file, world)?.every(({ file: by, text }) => {
        // these name benchmarks as examples and run with the fast tests
        if (TREE_CHECKS.includes(by)) return true;
        if (by === 'package.json') return /^\s*"bench(?::[\w-]+)?":/.test(text);
        return (SCRIPT.test(by) || world.now.fast.includes(by) || world.now.web.includes(by)) && measures(by);
      });
      bench.set(file, all ?? false);
    }
    return bench.get(file)!;
  };
  return {
    benchmark: (file: string) => {
      if (!BENCH.test(file)) return false;
      const ok = measures(file);
      // an answer reached through a cycle may rest on one that came out false later
      bench.clear();
      return ok;
    },
    /** A fast test that runs alone. */
    fast: (file: string) => TEST.test(file) && world.now.fast.includes(file) && world.exists(file) && unused(file),
    web: (file: string) => TEST.test(file) && world.now.web.includes(file) && !world.now.fast.includes(file) && world.exists(file) && unused(file),
    /** A fast or web test that is gone, from its list and from every file that used it. */
    gone: (file: string) => {
      if (!TEST.test(file) || world.exists(file)) return false;
      const listed = (lists: World['base']) => (lists.fast?.includes(file) ?? false) || (lists.web?.includes(file) ?? false);
      return listed(world.base) && !listed(world.now) && unused(file);
    },
  };
}

/** The fast tests a changed list adds, or null when it holds something else than tests that are there. */
function added(list: Followed, world: World): string[] | null {
  const was = world.base[list];
  if (!was) return null;
  const now = world.now[list];
  const more = now.filter((f) => !was.includes(f));
  if (![...more, ...was.filter((f) => !now.includes(f))].every((f) => TEST.test(f)) || !more.every(world.exists)) return null;
  return list === 'fast' ? more : [];
}

/** What of the suites a change reaches (null: git cannot say, so all of it). */
export function checkScope(files: string[] | null, world: World): Scope {
  const every = world.now.fast;
  if (files === null) return { fast: every, narrowed: false, render: true, ui: true };
  const is = rules(world);
  const followed = files.filter((f) => !is.benchmark(f));
  const render = reaches(
    followed.filter((f) => !(f in LISTS) && !is.fast(f) && !is.web(f) && !is.gone(f)),
    SKIP.render,
  );
  const ui = reachesUi(followed);
  const tests = files.filter((f) => reaches([f], SKIP.test));
  if (!tests.length) return { fast: [], narrowed: false, render, ui };
  const picked = new Set(TREE_CHECKS);
  for (const f of tests) {
    const more = f in LISTS ? added(LISTS[f]!, world) : is.fast(f) ? [f] : is.gone(f) ? [] : null;
    if (!more) return { fast: every, narrowed: false, render, ui };
    for (const m of more) picked.add(m);
  }
  if (![...picked].every((f) => every.includes(f))) return { fast: every, narrowed: false, render, ui };
  return { fast: every.filter((f) => picked.has(f)), narrowed: true, render, ui };
}

const git = (...args: string[]) =>
  execFileSync('git', args, { cwd: REPO, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], maxBuffer: 256 * 1024 * 1024 });

/** This checkout, uncommitted files included. */
export function checkout(): World {
  const before = (list: Followed) => {
    try {
      return parseList(git('show', `${localBase()}:test/lists/${list}.txt`));
    } catch {
      return null;
    }
  };
  const found = new Map<string, Mention[] | null>();
  return {
    now: { fast: testFiles('fast'), web: testFiles('web') },
    base: { fast: before('fast'), web: before('web') },
    exists: (f) => fs.existsSync(path.join(REPO, f)),
    grep: (text) => {
      if (!found.has(text)) found.set(text, search(text));
      return found.get(text)!;
    },
  };
}

function search(text: string): Mention[] | null {
  try {
    return git('grep', '--untracked', '-I', '-n', '-z', '-F', '-e', text)
      .split('\n')
      .filter(Boolean)
      .map((l) => {
        const [file, , ...rest] = l.split('\0');
        return { file: file!, text: rest.join('\0') };
      });
  } catch (e) {
    // git grep exits 1 when no line has it
    return (e as { status?: number }).status === 1 ? [] : null;
  }
}
