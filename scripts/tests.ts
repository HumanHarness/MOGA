// Runs one list of test files (test/lists/<list>.txt, one file per line) with that list's flags: `pnpm test`,
// `pnpm test:render` and `pnpm test:web`. Files after the list's name run alone, with the same flags:
//   node scripts/tests.ts fast test/ops.test.ts
// Keeping the lists one file per line, not in package.json, lets two changes that each add a test merge cleanly.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { holdBadPorts } from './hold-ports.ts';
import { watchTests } from './watch-tests.ts';

const REPO = path.resolve(import.meta.dirname, '..');

/** Each list's flags after the ones every list shares. */
export const LISTS = {
  // node:ffi: test/tsx-ops/resources.ts has glibc give back freed memory before it reads what a test holds
  // the timeout names a test that hangs, fails it and goes on with the others, before CI's 10-minute limit cancels the job
  // without a word; the slowest file takes about a minute there. FILE_LIMIT is for what it cannot see
  fast: ['--test-timeout=240000', ...(process.platform === 'linux' ? ['--experimental-ffi'] : [])],
  // Node's --test-timeout counts for a whole file, so it is only a file's guard: render tests take `test` from
  // test/slow-test.ts, which fails a stuck test after 90 s
  render: ['--test-timeout=300000'],
  web: ['--test-timeout=180000'],
  // run by hand, each as its top says: listed so test/test-lists.test.ts knows they are left out on purpose
  manual: [],
} satisfies Record<string, string[]>;

export type List = keyof typeof LISTS;

/** How long one file of a list may run in all, in ms, kept from outside its process (scripts/watch-tests.ts): longer
 * than its --test-timeout, which names the test itself. */
export const FILE_LIMIT: Record<List, number> = { fast: 270_000, render: 600_000, web: 600_000, manual: Infinity };

// CI runs the fast list on several runners (ci.yml's fast matrix): the random walks and the converter's exhaustive
// feature pairs on one, the rest, 8.5 minutes on one slow runner, dealt in turn to two. Keep new monkey
// files on the same runner. Local runs still use the whole fast list.
export const FAST_GROUPS = ['other-1', 'other-2', 'monkey'] as const;
const longWalks = (file: string) => file === 'test/convert-space.test.ts' || /(?:^|[-/])monkey(?:-|\.test\.ts$)/.test(file);

export function fastGroup(group: string): string[] {
  if (!(FAST_GROUPS as readonly string[]).includes(group)) throw new Error(`Unknown fast test group: ${group}`);
  if (group === 'monkey') return testFiles('fast').filter(longWalks);
  // in turn, so neighbours in the list (live-sync-*, engine-*), often slow together, go to both
  const rest = testFiles('fast').filter((file) => !longWalks(file));
  return rest.filter((_, i) => i % 2 === (group === 'other-1' ? 0 : 1));
}

/** The files a list names, as paths from the repository's root. */
export function testFiles(list: List): string[] {
  return parseList(fs.readFileSync(path.join(REPO, 'test/lists', `${list}.txt`), 'utf8'));
}

/** The files a list's text names. */
export function parseList(text: string): string[] {
  return text
    .split('\n')
    .map((l) => l.replace(/#.*/, '').trim())
    .filter(Boolean);
}

/** The node arguments that run a list, or only `files` with its flags. */
export function testArgs(list: List, files: string[] = testFiles(list)): string[] {
  return ['--import', './scripts/compile-cache.ts', '--import', './test/home.ts', '--test', ...LISTS[list], '--test-force-exit', ...files];
}

if (import.meta.main) {
  const [list, ...files] = process.argv.slice(2);
  if (!(list in LISTS) || list === 'manual') {
    console.error(
      `usage: node scripts/tests.ts <${Object.keys(LISTS)
        .filter((l) => l !== 'manual')
        .join('|')}> [test files]`,
    );
    process.exit(2);
  }
  const group = process.env.MOGA_FAST_GROUP;
  const selected = files.length ? files : list === 'fast' && group ? fastGroup(group) : undefined;
  await holdBadPorts();
  const child = spawn(process.execPath, testArgs(list as List, selected), { cwd: REPO, stdio: 'inherit' });
  const watched = watchTests(child.pid!, FILE_LIMIT[list as List]);
  // it ends once the tests have
  for (const signal of ['SIGINT', 'SIGTERM'] as const) process.on(signal, () => child.kill(signal));
  child.on('close', (code) => process.exit(watched.stop() ? 1 : (code ?? 1)));
}
