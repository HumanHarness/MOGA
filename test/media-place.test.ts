// Media work when the memory pool has no room for it (docs/decisions/resources.md#media-place): one ffmpeg and one ffprobe
// on the device always go on, the rest wait their turn or say so, and nothing learned from a refusal outlives it.
import child, { ChildProcess, spawn } from 'node:child_process';
import { setTimeout as sleep } from 'node:timers/promises';
import { once } from 'node:events';
import fs from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { Effect, Fiber } from 'effect';
import { FfmpegMemoryError, ffmpegSync, holdFfmpeg, runFfmpeg, startFfmpeg } from '../ops/ffmpeg.ts';
import { holdMemory, holdPages, poolState } from '../ops/memory-lease.ts';
import { claimMiB, memoryWanted, reservedMiB, wantMemory } from '../ops/memory-ledger.ts';
import { availableGiB, setMemoryCap, UI_GIB } from '../ops/memory.ts';
import { home } from '../ops/projects.ts';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'media-place-'));
const ledger = () => path.join(home(), 'memory');
const claims = () => (fs.existsSync(ledger()) ? fs.readdirSync(ledger()).filter((n) => n.endsWith('.claim')) : []);
const cap = (t: TestContext, gib: number) => {
  setMemoryCap(gib);
  t.after(() => setMemoryCap(0));
};
/** Node under ffprobe's name, so a run is counted as one. */
const probe = path.join(dir, process.platform === 'win32' ? 'ffprobe.exe' : 'ffprobe');
try {
  fs.linkSync(process.execPath, probe);
} catch {
  fs.copyFileSync(process.execPath, probe);
}
const node = path.join(dir, process.platform === 'win32' ? 'ffmpeg.exe' : 'ffmpeg');
try {
  fs.linkSync(process.execPath, node);
} catch {
  fs.copyFileSync(process.execPath, node);
}
const quick = ['-e', ''];

test('the last ffmpeg on the device still runs when the pool is too small or taken', async (t) => {
  // a 4 GB machine: half of it less the window's share
  cap(t, 1.9);
  assert.equal(ffmpegSync(node, quick).status, 0);
  await runFfmpeg(probe, quick);
  // a 2 GiB cap holds exactly one, until an idle engine has 128 MiB of it
  setMemoryCap(2);
  const engine = holdMemory(0.125)!;
  try {
    assert.equal(ffmpegSync(node, quick).status, 0);
    assert.equal(ffmpegSync(probe, quick).status, 0);
  } finally {
    engine();
  }
  assert.deepEqual(claims(), []);
  assert.equal(poolState().held, 0);
});

test('a device short of free memory still runs one', async (t) => {
  // 16 GB of Windows with 1 GB free is under the reserve every borrowing leaves
  const read = fs.readFileSync;
  const free = t.mock.method(os, 'freemem', () => 2 ** 30);
  const info = t.mock.method(fs, 'readFileSync', (f: fs.PathOrFileDescriptor, o?: BufferEncoding) =>
    f === '/proc/meminfo' ? 'MemAvailable: 1048576 kB' : read(f, o as BufferEncoding),
  );
  // macOS says it as a percent of the machine's own memory
  const run = child.execFileSync;
  const level = t.mock.method(child, 'execFileSync', (...a: Parameters<typeof run>) =>
    (a[1] as string[] | undefined)?.includes('kern.memorystatus_level') ? '1\n' : run(...a),
  );
  syncBuiltinESMExports();
  const real = () => (free.mock.restore(), info.mock.restore(), level.mock.restore(), syncBuiltinESMExports());
  t.after(real);
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() + 5000 });
  assert.equal(holdMemory(0.1, { ask: false }), undefined);
  // left by a process that crashed: nothing scans the claims for it when memory is short
  fs.mkdirSync(ledger(), { recursive: true });
  fs.writeFileSync(path.join(ledger(), `${2 ** 22 + 7}.512.d-${crypto.randomUUID()}.claim`), '');
  assert.equal(ffmpegSync(node, quick).status, 0);
  assert.equal(ffmpegSync(probe, quick).status, 0);
  // the reading is kept for a second: the tests after this one get this machine's own
  real();
  t.mock.timers.tick(2000);
  availableGiB();
});

test('one of each at a time past the pool: the next waits for it, and can be stopped', { timeout: 20000 }, async (t) => {
  cap(t, UI_GIB);
  const first = startFfmpeg('ffprobe', () => new ChildProcess());
  assert.equal(claims().length, 1);
  // a synchronous call cannot wait for work this process has to end itself
  assert.throws(() => ffmpegSync(probe, quick), FfmpegMemoryError);
  // an encode has a place of its own beside a long read
  assert.equal(ffmpegSync(node, quick).status, 0);
  const stop = new AbortController();
  const stopped = runFfmpeg(probe, quick, { signal: stop.signal });
  setTimeout(() => stop.abort(new Error('moved on')), 60);
  await assert.rejects(stopped, /moved on/);
  await assert.rejects(runFfmpeg(probe, quick, { stallMs: 200 }), { code: 'media/memory' });
  const next = runFfmpeg(probe, ['-e', 'process.stdout.write("done")']);
  setTimeout(() => first.emit('close', 0), 100);
  assert.equal(await next, 'done');
  assert.deepEqual(fs.readdirSync(ledger()), []);
  assert.equal(reservedMiB(), 0);
});

test('seed 2358: whatever order media work comes and goes in, at most one of each is past the pool', async (t) => {
  cap(t, UI_GIB + 0.75);
  let seed = 2358;
  const pick = (n: number) => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) >>> 8) % n;
  const live: { child: ChildProcess; mib: number }[] = [];
  const seen = new Set<string>();
  for (let i = 0; i < 200; i++) {
    if (live.length && pick(5) < 2) live.splice(pick(live.length), 1)[0]!.child.emit('close', 0);
    else {
      const cmd = pick(2) ? 'ffmpeg' : 'ffprobe';
      try {
        live.push({ child: startFfmpeg(cmd, () => new ChildProcess()), mib: cmd === 'ffmpeg' ? 512 : 102 });
        seen.add(cmd);
      } catch (e) {
        assert.ok(e instanceof FfmpegMemoryError);
        seen.add('refused ' + cmd);
      }
    }
    const names = claims();
    const past = (tag: string) => names.filter((n) => n.split('.')[2]!.startsWith(tag));
    assert.ok(past('d-').length <= 1 && past('c-').length <= 1);
    const inPool = names.filter((n) => !/^[cd]-/.test(n.split('.')[2]!)).reduce((n, x) => n + Number(x.split('.')[1]), 0);
    assert.ok(inPool <= 768);
    assert.equal(
      names.reduce((n, x) => n + Number(x.split('.')[1]), 0),
      live.reduce((n, x) => n + x.mib, 0),
    );
  }
  for (const { child } of live) child.emit('close', 0);
  assert.equal(seen.size, 4);
  assert.deepEqual(claims(), []);
});

test('two processes never hold the same place, and one that dies gives it back', { timeout: 30000 }, async (t) => {
  cap(t, UI_GIB);
  const code = `
    import { startFfmpeg } from './ops/ffmpeg.ts';
    import { ChildProcess } from 'node:child_process';
    let n = 0;
    try { startFfmpeg('ffprobe', () => new ChildProcess()); n = 1; } catch (e) { if (e.code !== 'media/memory') throw e; }
    console.log(n); setInterval(() => {}, 1000);`;
  const peer = spawn(process.execPath, ['--input-type=module', '-e', code], { stdio: ['ignore', 'pipe', 'inherit'], windowsHide: true });
  const closed = once(peer, 'close');
  try {
    assert.equal(String((await once(peer.stdout, 'data'))[0]).trim(), '1');
    const waiting = runFfmpeg(probe, ['-e', 'process.stdout.write("mine")']);
    await new Promise((r) => setTimeout(r, 150));
    assert.equal(claims().filter((n) => n.includes('.c-')).length, 1);
    peer.kill('SIGKILL');
    assert.equal(await waiting, 'mine');
  } finally {
    peer.kill('SIGKILL');
    await closed;
  }
  assert.deepEqual(claims(), []);
});

test("an export's sound is written with the encoder's own memory", async (t) => {
  cap(t, UI_GIB);
  const job = holdFfmpeg('ffmpeg');
  const encoder = job.run(() => startFfmpeg('ffmpeg', () => new ChildProcess()));
  assert.equal(claims().length, 1);
  encoder.emit('close', 0);
  // between the picture and its sound nothing else can take it
  assert.equal(claims().length, 1);
  assert.throws(() => holdFfmpeg('ffmpeg'), FfmpegMemoryError);
  await job.run(async () => {
    await runFfmpeg(probe, quick);
    assert.equal(ffmpegSync(node, quick).status, 0);
  });
  // given back while a child still runs, it lasts until that child ends
  const last = job.run(() => startFfmpeg('ffmpeg', () => new ChildProcess()));
  job.release();
  job.release();
  assert.equal(claims().length, 1);
  last.emit('close', 0);
  assert.deepEqual(claims(), []);
});

test('pages kept for the next still are given back to a job that needs the room', { timeout: 20000 }, async (t) => {
  const { Renderer } = await import('../ops/render.ts');
  const { Project } = await import('../ops/project.ts');
  const { EventEmitter } = await import('node:events');
  const { leasePages } = await import('../ops/memory-lease.ts');
  fs.writeFileSync(path.join(dir, 'moga.json'), '{}');
  const project = new Project(dir);
  t.mock.method(project, 'compiled', () => compiled);
  t.mock.method(project, 'isPinned', () => false);
  const compiled = { meta: { width: 16, height: 16, fps: 24 }, groups: [] };
  const renderer = new Renderer(project, { baseUrl: 'http://127.0.0.1:1' });
  t.after(() => renderer.close());
  const page = () => {
    let closed = false;
    return Object.assign(new EventEmitter(), {
      errors: [],
      goto: async () => {},
      evaluate: async () => {},
      isClosed: () => closed,
      async close() {
        if (closed) return;
        closed = true;
        (this as unknown as import('node:events').EventEmitter).emit('close');
      },
    });
  };
  const browser = { version: () => '999.0', newPage: async () => page(), close: async () => {} };
  t.mock.method(renderer, 'browser', async () => browser);
  (renderer as unknown as { launched: unknown }).launched = browser;
  // a 4 GiB cap holds two kept pages and nothing beside them
  cap(t, 4);
  const keep = async () => {
    const pages = await Promise.all(['one', 'two'].map((composition) => renderer.page({ composition })));
    for (const p of pages) await renderer.release(p);
    assert.equal(renderer.keptPages, 2);
  };
  await keep();
  assert.equal(poolState().held, 1.9);
  const emergency = holdPages('page', 1);
  assert.ok(emergency.emergency);
  emergency.release();
  await new Promise((r) => setTimeout(r, 50));
  // one page's room was asked for, so one page went
  assert.equal(renderer.keptPages, 1);
  assert.equal(poolState().held, 1);
  await keep();
  // an export: its encoder beside a page of its own, from the pool
  await Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const other = yield* Effect.acquireRelease(
          Effect.sync(() => holdPages('page', 1)),
          (l) => Effect.sync(l.release),
        );
        assert.ok(other.emergency);
        yield* leasePages('page', 1);
      }),
    ),
  );
  assert.ok(renderer.keptPages < 2);
  // another process waiting is heard too
  await keep();
  const peer = spawn(
    process.execPath,
    ['--input-type=module', '-e', `import { wantMemory } from './ops/memory-ledger.ts'; wantMemory(); setInterval(() => {}, 1000)`],
    {
      stdio: 'ignore',
      windowsHide: true,
    },
  );
  const closed = once(peer, 'close');
  try {
    const end = Date.now() + 10000;
    while (renderer.keptPages && Date.now() < end) await new Promise((r) => setTimeout(r, 25));
    assert.equal(renderer.keptPages, 0);
    assert.ok(memoryWanted());
  } finally {
    peer.kill('SIGKILL');
    await closed;
  }
  assert.equal(memoryWanted(), false);
  await renderer.dropKept();
  assert.deepEqual(fs.readdirSync(ledger()), []);
});

test('a job that waits says so while it waits, and only then', { timeout: 15000 }, async () => {
  const { leasePages } = await import('../ops/memory-lease.ts');
  const wants = () => fs.readdirSync(ledger()).filter((n) => n.endsWith('.want'));
  const first = holdPages('page', 1, UI_GIB);
  try {
    const waiting = Effect.runFork(Effect.scoped(leasePages('page', 1, UI_GIB)));
    await new Promise((r) => setTimeout(r, 50));
    assert.equal(wants().length, 1);
    // its own wait is no reason for this process to give back twice
    assert.equal(memoryWanted(), false);
    await Effect.runPromise(Fiber.interrupt(waiting));
    assert.deepEqual(wants(), []);
    const [a, b] = [wantMemory(), wantMemory()];
    a();
    assert.equal(wants().length, 1);
    b();
    b();
    assert.deepEqual(wants(), []);
  } finally {
    first.release();
  }
});

test('a claim is not refused because other processes come and go while it is checked', async (t) => {
  fs.mkdirSync(ledger(), { recursive: true });
  const peer = path.join(ledger(), `${process.ppid}.1.e-f-1.claim`);
  const read = fs.readdirSync;
  let left = 3;
  const scan = t.mock.method(fs, 'readdirSync', (d: string) => {
    const list = read(d);
    if (d === ledger() && left-- > 0) (fs.existsSync(peer) ? fs.rmSync : (f: string) => fs.writeFileSync(f, ''))(peer);
    return list;
  });
  try {
    const release = claimMiB(64, 128);
    assert.ok(release);
    release();
  } finally {
    scan.mock.restore();
    fs.rmSync(peer, { force: true });
  }
});

test('a MOGA home that cannot be written still runs media work, counted in this process', async (t) => {
  cap(t, UI_GIB + 1);
  fs.rmSync(ledger(), { recursive: true, force: true });
  const make = fs.mkdirSync;
  const denied = t.mock.method(fs, 'mkdirSync', (d: string, o?: fs.MakeDirectoryOptions) => {
    if (d === ledger()) throw Object.assign(new Error('read-only file system'), { code: 'EROFS' });
    return make(d, o);
  });
  t.after(() => denied.mock.restore());
  assert.equal(ffmpegSync(node, quick).status, 0);
  const children = [1, 2, 3].map(() => startFfmpeg('ffmpeg', () => new ChildProcess()));
  assert.equal(poolState().held, 1.5);
  // the cap still holds: two in the pool, one past it
  assert.throws(() => startFfmpeg('ffmpeg', () => assert.fail('past the cap')), FfmpegMemoryError);
  for (const c of children) c.emit('close', 0);
  assert.equal(poolState().held, 0);
  assert.equal(await runFfmpeg(probe, ['-e', 'process.stdout.write("ok")']), 'ok');
});

/** A program that says `out` and ends well, in ffprobe's place. */
const says = (start: typeof import('node:child_process').spawn, out: string) =>
  start(process.execPath, ['-e', `process.stdout.write(${JSON.stringify(out)})`], { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });

test('a refusal is not remembered as a file with no length, and finding media still lists the files', async (t) => {
  const { default: child } = await import('node:child_process');
  const { syncBuiltinESMExports } = await import('node:module');
  const { sortRows } = await import('../ops/library-sort.ts');
  const { fileLength } = await import('../ops/registry/tsx-read.ts');
  const { findMedia } = await import('../ops/references.ts');
  const { probeMedia } = await import('../ops/media-read.ts');
  fs.mkdirSync(path.join(dir, 'media'), { recursive: true });
  const sound = path.join(dir, 'media', 'a.wav');
  const video = path.join(dir, 'media', 'b.mp4');
  for (const f of [sound, video]) fs.writeFileSync(f, 'x');
  const out = '{"streams":[{"codec_type":"video","width":4,"height":2}],"format":{"duration":"2"}}';
  const { spawn: start } = child;
  const sync = t.mock.method(child, 'spawnSync', () => ({ status: 0, stdout: out }));
  const run = t.mock.method(child, 'spawn', () => says(start, out));
  syncBuiltinESMExports();
  t.after(() => (sync.mock.restore(), run.mock.restore(), syncBuiltinESMExports()));
  cap(t, UI_GIB);
  const busy = startFfmpeg('ffprobe', () => new ChildProcess());
  const rows = () => [{ kind: 'media', media: 'audio', name: 'media/a.wav', title: 'a' }] as unknown as Parameters<typeof sortRows>[0];
  assert.equal(fileLength(video), undefined);
  const found = await findMedia(path.join(dir, 'media'));
  assert.deepEqual(found.map((m) => m.name).sort(), ['a.wav', 'b.mp4']);
  assert.ok(found.every((m) => m.duration === undefined));
  busy.emit('close', 0);
  assert.equal((await findMedia(path.join(dir, 'media'))).find((m) => m.name === 'b.mp4')?.duration, 2);
  for (const f of [sound, video]) assert.equal(probeMedia(f).duration, 2);
  assert.equal(fileLength(video), 2);
  assert.equal((await sortRows(rows(), dir))[0]!.duration, 2);
});

test('files that cannot be read for want of memory take one wait together, and are read when asked again', { timeout: 30000 }, async (t) => {
  const { knownMedia, probeMedia, readAhead } = await import('../ops/media-read.ts');
  if (child.spawnSync('ffprobe', ['-version']).error) return t.skip('no ffprobe');
  const files = Array.from({ length: 20 }, (_, i) => path.join(dir, `many-${i}.wav`));
  // a second of silence: 8 kHz, mono, 16 bits
  const wav = Buffer.alloc(44 + 16000);
  wav.write('RIFF', 0);
  wav.writeUInt32LE(wav.length - 8, 4);
  wav.write('WAVEfmt ', 8);
  wav.writeUInt32LE(16, 16);
  wav.writeUInt16LE(1, 20);
  wav.writeUInt16LE(1, 22);
  wav.writeUInt32LE(8000, 24);
  wav.writeUInt32LE(16000, 28);
  wav.writeUInt16LE(2, 32);
  wav.writeUInt16LE(16, 34);
  wav.write('data', 36);
  wav.writeUInt32LE(16000, 40);
  for (const f of files) fs.writeFileSync(f, wav);
  cap(t, UI_GIB);
  const busy = startFfmpeg('ffprobe', () => new ChildProcess());
  const began = Date.now();
  await readAhead(files);
  const waited = Date.now() - began;
  assert.ok(files.every((f) => knownMedia(f) === undefined));
  // every file waiting its turn would be five waits, one after another
  await assert.rejects(runFfmpeg(probe, quick, { waitMs: 5000 }), { code: 'media/memory' });
  assert.ok(waited < 2 * (Date.now() - began - waited), `20 files waited ${waited} ms`);
  busy.emit('close', 0);
  await readAhead(files);
  assert.ok(files.every((f) => knownMedia(f)?.duration === 1));
  assert.equal(probeMedia(files[0]!).duration, 1);
});

test('an export that keeps its ffmpeg leaves the place to short jobs, and a second export waits for the first', { timeout: 20000 }, async (t) => {
  const { holdFfmpegSoon } = await import('../ops/ffmpeg.ts');
  cap(t, UI_GIB);
  const film = await holdFfmpegSoon('ffmpeg');
  t.after(film.release);
  assert.equal(ffmpegSync(node, quick).status, 0);
  // a contact sheet running beside it holds the other place
  startFfmpeg('ffmpeg', () => new ChildProcess()).emit('close', 0);
  let second = false;
  const next = holdFfmpegSoon('ffmpeg').then((job) => ((second = true), job));
  await sleep(400);
  assert.equal(second, false);
  // the film's own sound runs in what it holds
  assert.equal(film.run(() => ffmpegSync(node, ['-e', 'process.stdout.write("sound")'], { encoding: 'utf8' })).stdout, 'sound');
  film.release();
  (await next).release();
  assert.deepEqual(claims(), []);
  assert.equal(reservedMiB(), 0);
});

const still = ['-e', 'setInterval(() => {}, 1000)'];

test('background work that never moves keeps nobody waiting, and gives everything back when it is ended', { timeout: 15000 }, async (t) => {
  cap(t, UI_GIB);
  const starved = runFfmpeg(probe, still, { background: true, stallMs: 1500 });
  const ended = assert.rejects(starved, /no progress/);
  // a second one waits for the first, whatever it runs
  await assert.rejects(runFfmpeg(probe, quick, { background: true, waitMs: 100 }), { code: 'media/memory' });
  const began = Date.now();
  assert.equal(ffmpegSync(probe, quick).status, 0);
  assert.equal(ffmpegSync(node, quick).status, 0);
  assert.equal(await runFfmpeg(probe, ['-e', 'process.stdout.write("now")']), 'now');
  assert.ok(Date.now() - began < 1000);
  assert.deepEqual(
    claims().map((n) => n.split('.')[2]!.slice(0, 2)),
    ['b-'],
  );
  await ended;
  assert.deepEqual(fs.readdirSync(ledger()), []);
  assert.equal(reservedMiB(), 0);
  assert.equal(poolState().held, 0);
  await runFfmpeg(probe, quick, { background: true });
});

test('a full pool of starved background work leaves the places to what a person asked for', { timeout: 15000 }, async (t) => {
  cap(t, UI_GIB + 0.5);
  const stop = new AbortController();
  const starved = Array.from({ length: 6 }, () => runFfmpeg(probe, still, { background: true, signal: stop.signal }));
  const all = Promise.allSettled(starved);
  try {
    assert.equal(claims().length, 6);
    assert.equal(ffmpegSync(probe, quick).status, 0);
    assert.equal(ffmpegSync(node, quick).status, 0);
  } finally {
    stop.abort(new Error('enough'));
    await all;
  }
  assert.deepEqual(fs.readdirSync(ledger()), []);
});

test('a probe that was killed is not remembered as a file with no length or no sound', async (t) => {
  const { default: child } = await import('node:child_process');
  const { syncBuiltinESMExports } = await import('node:module');
  const { fileLength } = await import('../ops/registry/tsx-read.ts');
  const { hasSound } = await import('../ops/sound-mix.ts');
  const { probeMedia, readAhead } = await import('../ops/media-read.ts');
  const file = path.join(dir, 'killed.mp4');
  fs.writeFileSync(file, 'x');
  const killed = { status: null, signal: 'SIGKILL', stdout: '', stderr: '' };
  let answer: object = killed;
  const { spawn: start } = child;
  const sync = t.mock.method(child, 'spawnSync', () => answer);
  const run = t.mock.method(child, 'spawn', () => {
    const p = start(process.execPath, still, { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
    p.kill('SIGKILL');
    return p;
  });
  syncBuiltinESMExports();
  t.after(() => (sync.mock.restore(), run.mock.restore(), syncBuiltinESMExports()));
  await readAhead([file]);
  assert.equal(run.mock.callCount(), 1);
  assert.throws(() => probeMedia(file), /ended by SIGKILL/);
  assert.equal(fileLength(file), undefined);
  assert.equal(await hasSound(file), false);
  answer = { status: 0, stdout: '{"format":{"duration":"2"}}' };
  run.mock.mockImplementation(() => says(start, '0\n'));
  assert.equal(await hasSound(file), true);
  assert.equal(probeMedia(file).duration, 2);
  assert.equal(fileLength(file), 2);
  assert.deepEqual(claims(), []);
});
