// How the desktop runs a transcription (#2011, ops/speech-job.ts): a place in the queue heavy work shares with the
// proxies, then a process of its own, below the Studio in priority and never throttled to the efficiency cores. The
// model is 240 MB, so small programs stand in for the one that loads it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { setImmediate as tick } from 'node:timers/promises';
import { build } from 'esbuild';
import { heldCores } from '../ops/cores.ts';
import { holdMemory, poolState } from '../ops/memory-lease.ts';
import { setMemoryCap } from '../ops/memory.ts';
import { proxyDemand, queueProxy } from '../ops/proxy-jobs.ts';
import type { QueueReason } from '../ops/render-jobs.ts';
import { JobRunner } from '../ops/render-jobs.ts';
import { claimOutputs } from '../ops/render-outputs.ts';
import { speechProgram, transcribe } from '../ops/speech-job.ts';
import { priorityFlags } from '../ops/speech/priority.ts';
import { runFile } from '../ops/speech/runs.ts';

const ROOT = path.resolve(import.meta.dirname, '..');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-speech-'));
test.after(() => fs.rmSync(tmp, { recursive: true, force: true }));
const program = (name: string, body: string) => {
  const f = path.join(tmp, `${name}.mjs`);
  fs.writeFileSync(f, `process.once('message', async (ask) => {\n${body}\n});\n`);
  return f;
};
const ANSWER = `process.send({ result: { duration: 1, lang: 'en', by: ask.file, segments: [], words: [] } }, () => process.exit());`;
const signal = () => new AbortController().signal;
async function until(ready: () => boolean) {
  const limit = Date.now() + 10_000;
  while (!ready()) {
    assert.ok(Date.now() < limit, 'never reached the expected state');
    await tick();
  }
}

test('a transcription reports its steps and answers what its process heard', async () => {
  const steps: unknown[] = [];
  const t = await transcribe({
    file: 'talk.wav',
    signal: signal(),
    program: program('answers', `process.send({ step: 'transcribe', done: 1, total: 2 });\n${ANSWER}`),
    progress: (...s) => steps.push(s),
  });
  assert.equal(t.by, 'talk.wav');
  assert.deepEqual(steps, [['transcribe', 1, 2]]);
  // the answer comes first, the place back once the process has ended
  await until(() => poolState().held === 0);
});

test("a transcription names where its run is kept, by the file's fingerprint and the language asked (#2084)", async () => {
  const keep = (
    await transcribe({
      file: 'talk.wav',
      hash: 'abc/123',
      lang: 'ja',
      signal: signal(),
      program: program('names', `process.send({ result: { duration: 1, lang: 'en', by: ask.keep, segments: [], words: [] } }, () => process.exit());`),
    })
  ).by;
  assert.equal(keep, runFile('abc/123', 'ja'));
  assert.notEqual(runFile('abc/123', 'ja'), runFile('abc/123', undefined));
  assert.ok(!path.basename(keep).includes('/'));
  await until(() => poolState().held === 0);
});

test('a transcription waits for a render to end, saying why, and starts then', async () => {
  const why: QueueReason[] = [];
  const finish = claimOutputs(['speech-test.mp4'], 'test');
  let done = false;
  const t = transcribe({ file: 'a', signal: signal(), program: program('waits', ANSWER), queued: (w) => why.push(w) }).then(() => (done = true));
  await until(() => why.length > 0);
  assert.deepEqual(why, ['foreground']);
  assert.equal(done, false);
  finish();
  await t;
});

test('a transcription takes one of the two places, so one proxy runs beside it and the next waits', async (t) => {
  t.mock.method(os, 'availableParallelism', () => 8);
  const stop = new AbortController();
  let started = false;
  const speech = transcribe({
    file: 'a',
    signal: stop.signal,
    program: program('stays', `process.send({ step: 'find', done: 0, total: 1 }); setInterval(() => {}, 1000);`),
    progress: () => (started = true),
  });
  await until(() => started);
  const runner = new JobRunner();
  let release!: () => void;
  const held = new Promise<void>((r) => (release = r));
  const proxy = (src: string) => queueProxy(runner, { dir: tmp, src, key: `speech/${src}`, size: 720, format: 'h264', manual: false, run: () => held })!;
  const first = proxy('one');
  const second = proxy('two');
  await until(() => runner.describe(second.id).reason === 'capacity');
  assert.equal(runner.describe(first.id).stage, 'probing');
  stop.abort(new Error('stopped'));
  await assert.rejects(speech, /stopped/);
  await until(() => runner.describe(second.id).stage === 'probing');
  release();
  await Promise.all([runner.wait(first.id), runner.wait(second.id)]);
  assert.equal(poolState().held, 0);
});

test('with the memory cap too small for the model, a transcription with nothing else running goes on', async (t) => {
  setMemoryCap(2);
  t.after(() => setMemoryCap(0));
  let held = 0;
  await transcribe({
    file: 'a',
    signal: signal(),
    program: program('small', "process.send({ step: 'find', done: 0, total: 1 });" + ANSWER),
    progress: () => (held = poolState().held),
  });
  assert.equal(held, 1.1);
  assert.equal(heldCores(), 0);
  assert.equal(poolState().held, 0);
});

test('cancelling while queued starts no process and leaves the queue', async () => {
  const stop = new AbortController();
  const marker = path.join(tmp, 'started');
  proxyDemand(tmp, { window: 'speech', busy: true, playing: false, late: false, clips: [] });
  const t = transcribe({
    file: 'a',
    signal: stop.signal,
    program: program('never', `(await import('node:fs')).writeFileSync(${JSON.stringify(marker)}, '');\n${ANSWER}`),
    queued: () => stop.abort(new Error('changed my mind')),
  });
  await assert.rejects(t, /changed my mind/);
  proxyDemand(tmp, { window: 'speech', busy: false, playing: false, late: false, clips: [] });
  await transcribe({ file: 'a', signal: signal(), program: program('next', ANSWER) });
  assert.equal(fs.existsSync(marker), false);
  await until(() => poolState().held === 0);
});

test('a synchronous fork failure returns the speech place, its memory and its threads', async () => {
  await assert.rejects(transcribe({ file: 'a', signal: signal(), program: 'bad\0path' }), { code: 'ERR_INVALID_ARG_VALUE' });
  assert.equal(heldCores(), 0);
  assert.equal(poolState().held, 0);
});

test('a process that fails or dies fails the transcription with what it said', async () => {
  await assert.rejects(
    transcribe({ file: 'a', signal: signal(), program: program('fails', `process.send({ error: 'no sound in it' }, () => process.exit());`) }),
    /no sound in it/,
  );
  await assert.rejects(
    transcribe({ file: 'a', signal: signal(), program: program('dies', `console.error('out of memory'); process.exit(3);`) }),
    /3.*out of memory/,
  );
  assert.equal(poolState().held, 0);
});

/** A stand-in that stays after it answers, as the real process does, naming itself. `find` steps say how many readers it
 * was allowed; asked for `waits`, it answers once it has been told to let one go. */
const STAYS = `let crew = 1; let fewer; const shrunk = new Promise((r) => (fewer = r));
  const work = async ({ file }) => {
    process.send({ step: 'transcribe', done: 0, total: file === 'waits' ? 40 : 4 });
    if (file === 'waits') await shrunk;
    process.send({ result: { duration: 1, lang: 'en', by: String(process.pid), segments: [], words: [] } });
  };
  process.on('message', (m) => {
    if (!('crew' in m)) return work(m);
    process.send({ step: 'find', done: m.crew, total: 0 });
    if (m.crew < crew) { process.send({ left: true }); fewer(); }
    crew = m.crew;
  });
  process.once('disconnect', () => process.exit());
  work(ask);`;
test('files after one another share one process, whose memory anything else may have back', async () => {
  const stays = program('keeps', STAYS);
  const run = (file: string) => transcribe({ file, signal: signal(), program: stays });
  const first = await run('one');
  assert.equal(poolState().held, 1.1, 'kept, and counted');
  const second = await run('two');
  assert.equal(second.by, first.by);
  // a cap with room for nothing beside it: the next borrowing takes the kept process's memory
  const { pool } = poolState();
  assert.equal(holdMemory(pool - 0.5), undefined);
  await until(() => poolState().held === 0);
  const third = await run('three');
  assert.notEqual(third.by, first.by);
  assert.equal(holdMemory(poolState().pool - 0.5), undefined);
  await until(() => poolState().held === 0);
});

test('a second reader joins when nothing else wants the place, and goes when the Studio plays', async (t) => {
  t.mock.method(os, 'availableParallelism', () => 8);
  const crews: number[] = [];
  const told = (step: string, done: number) => step === 'find' && crews.push(done);
  const stays = program('readers', STAYS);
  const long = transcribe({ file: 'waits', signal: signal(), program: stays, progress: told });
  await until(() => crews.length === 1);
  assert.deepEqual(crews, [2]);
  assert.equal(poolState().held, 2.2);
  proxyDemand(tmp, { window: 'reader', busy: false, playing: true, late: false, clips: [] });
  await long;
  assert.deepEqual(crews, [2, 1]);
  proxyDemand(tmp, { window: 'reader', busy: false, playing: false, late: false, clips: [] });
  await until(() => poolState().held === 1.1);
  // too short to be worth loading the model again
  await transcribe({ file: 'short', signal: signal(), program: stays, progress: told });
  assert.deepEqual(crews, [2, 1]);
  assert.equal(holdMemory(poolState().pool - 0.5), undefined);
  await until(() => poolState().held === 0);
});

test('a proxy that waits for a place gets the second reader’s', async (t) => {
  t.mock.method(os, 'availableParallelism', () => 8);
  const crews: number[] = [];
  const long = transcribe({
    file: 'waits',
    signal: signal(),
    program: program('yields', STAYS),
    progress: (step, done) => step === 'find' && crews.push(done),
  });
  await until(() => crews.length === 1);
  const runner = new JobRunner();
  const proxy = queueProxy(runner, { dir: tmp, src: 'mid', key: 'speech/mid', size: 720, format: 'h264', manual: false, run: async () => ({}) as never })!;
  await runner.wait(proxy.id);
  await long;
  assert.equal(crews[1], 1);
  assert.equal(holdMemory(poolState().pool - 0.5), undefined);
  await until(() => poolState().held === 0);
});

test('the process runs below the Studio, and Windows may not throttle it to the efficiency cores', () => {
  const url = pathToFileURL(path.join(ROOT, 'ops/speech/priority.ts')).href;
  const read = `import os from 'node:os'; import { belowTheStudio } from ${JSON.stringify(url)};
    const failed = await belowTheStudio(); const out = { failed: failed ?? null, priority: os.getPriority() };
    if (process.platform === 'win32') {
      const { functions: k } = (await import('node:ffi')).dlopen('kernel32.dll', {
        GetCurrentProcess: { arguments: [], return: 'pointer' },
        GetProcessInformation: { arguments: ['pointer', 'i32', 'buffer', 'u32'], return: 'i32' } });
      const b = Buffer.alloc(12); b.writeUInt32LE(1, 0);
      k.GetProcessInformation(k.GetCurrentProcess(), 4, b, 12);
      out.control = b.readUInt32LE(4); out.state = b.readUInt32LE(8);
    }
    console.log(JSON.stringify(out));`;
  const r = spawnSync(process.execPath, [...priorityFlags(), '--input-type=module', '-e', read], { encoding: 'utf8' });
  const said = JSON.parse(r.stdout) as { failed: string | null; priority: number; control?: number; state?: number };
  assert.equal(said.failed, null, r.stderr);
  // below normal, or where this run already is when that is as low (a check started with `nice -n 10`)
  assert.equal(said.priority, Math.max(os.getPriority(), os.constants.priority.PRIORITY_BELOW_NORMAL));
  if (process.platform === 'win32') assert.deepEqual([said.control, said.state], [1, 0]);
});

test('the bundled program answers in a package with no sources', async () => {
  assert.equal(speechProgram(), path.join(ROOT, 'ops', 'speech', 'process.ts'));
  const bundled = path.join(tmp, 'dist', 'transcribe.js');
  await build({
    entryPoints: [speechProgram()],
    outfile: bundled,
    bundle: true,
    platform: 'node',
    format: 'esm',
    target: 'node26',
    packages: 'external',
    logLevel: 'error',
  });
  // without the model it has nothing to read: its own error comes back, not a missing module
  const keep = process.env.MOGA_SPEECH_MIRROR;
  process.env.MOGA_SPEECH_MIRROR = 'http://127.0.0.1:9';
  try {
    await assert.rejects(transcribe({ file: path.join(tmp, 'none.wav'), signal: signal(), program: bundled }), (e: Error) => {
      assert.doesNotMatch(e.message, /ERR_MODULE_NOT_FOUND|Cannot find/);
      return true;
    });
  } finally {
    if (keep === undefined) delete process.env.MOGA_SPEECH_MIRROR;
    else process.env.MOGA_SPEECH_MIRROR = keep;
  }
});
