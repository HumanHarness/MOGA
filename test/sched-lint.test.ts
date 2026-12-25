// Design lint, sched/*: what takes memory, cores or cache disk takes it from an account (docs/decisions/resources.md).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checkSched, noteFor, schedFiles, tightenSched, unaccounted } from '../scripts/sched-lint.ts';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

test('a worker, the machine read, a semaphore, a pool of more than one and a spawned engine are each seen in TypeScript', () => {
  const text = [
    'const w = new Worker(src);',
    'const n = os.availableParallelism();',
    'const m = navigator.deviceMemory;',
    'const s = Semaphore.makeUnsafe(4);',
    'Effect.forEach(xs, f, { concurrency: n });',
    'Effect.forEach(xs, f, { concurrency: 1 });',
    'const p = spawn(ffmpegPath, args);',
    "const q = spawn('git', args);",
    'const PROXY_GIB = 0.5;',
    'const SPEECH_GIB = 1.1;',
    '// new Worker( in a comment',
  ].join('\n');
  assert.deepEqual(
    unaccounted('ops/x.ts', text).map((f) => f.line),
    [1, 2, 3, 4, 5, 7, 9, 10],
  );
});

test('threads, pools, the cores read and budgets are seen in Rust, and its tests are left alone', () => {
  const text = [
    '#[cfg(test)]',
    'mod testing;',
    'pub const AHEAD_BYTES: usize = 1 << 30;',
    'const KEEP: usize = 16;',
    'const AAC_BYTES: u32 = 24_000;',
    'std::thread::spawn(move || work());',
    'let n = std::thread::available_parallelism();',
    'rayon::ThreadPoolBuilder::new();',
    '#[cfg(test)]',
    'mod tests {',
    '    fn t() { std::thread::spawn(|| ()); }',
    '}',
  ].join('\n');
  assert.deepEqual(
    unaccounted('engine/src/x.rs', text).map((f) => f.line),
    [3, 4, 6, 7, 8],
  );
});

test('an account module sizes what it lends, and a note names the class and account or why it holds nothing', () => {
  assert.deepEqual(unaccounted('ops/memory-lease.ts', 'Semaphore.makeUnsafe(1);'), []);
  assert.deepEqual(unaccounted('engine/src/media/cpu.rs', 'rayon::ThreadPoolBuilder::new();'), []);
  const lines = ['// sched: later via memory', '', 'new Worker(src);'];
  assert.deepEqual(noteFor(lines, 3), { ok: true });
  assert.equal(noteFor(['// sched: later via memory', '', '', 'x'], 4), null, 'three lines up is too far');
  assert.deepEqual(noteFor(['std::thread::spawn(f); // sched: exempt reads one pipe'], 1), { ok: true });
  assert.match((noteFor(['// sched: soon via memory', 'x'], 2) as { why: string }).why, /not a class/);
  assert.match((noteFor(['// sched: later via heap', 'x'], 2) as { why: string }).why, /not an account/);
  assert.match((noteFor(['// sched: it is fine', 'x'], 2) as { why: string }).why, /neither/);
  assert.deepEqual(unaccounted('ops/x.ts', '// sched: asked via jobs\nconst w = new Worker(src);'), []);
});

test('the count from before the rule may only go down, and a broken note is reported whatever the count', () => {
  const two = 'new Worker(a);\nnew Worker(b);\n';
  assert.equal(checkSched([{ rel: 'ops/a.ts', text: two }], { 'ops/a.ts': 2 }).length, 0);
  assert.equal(checkSched([{ rel: 'ops/a.ts', text: two }], { 'ops/a.ts': 1 }).length, 2);
  assert.equal(checkSched([{ rel: 'ops/b.ts', text: two }], {}).length, 2);
  const broken = '// sched: soon via memory\nnew Worker(a);\n';
  assert.equal(checkSched([{ rel: 'ops/a.ts', text: broken }], { 'ops/a.ts': 5 }).length, 1);
  assert.deepEqual(tightenSched([{ rel: 'ops/a.ts', text: two }], { 'ops/a.ts': 5, 'ops/gone.ts': 1 }), { 'ops/a.ts': 2 });
});

test('the repository passes against its recorded counts, and they name only files that still need them', () => {
  const known = JSON.parse(fs.readFileSync(path.join(REPO, 'design/sched.json'), 'utf8'));
  const files = schedFiles(REPO);
  assert.deepEqual(checkSched(files, known), []);
  assert.deepEqual(tightenSched(files, known), known);
});
