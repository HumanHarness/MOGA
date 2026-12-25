// ffmpeg and ffprobe in the background (ops/ffmpeg.ts runFfmpeg): a run that stops making progress is ended instead of
// holding its queue for ever, a stopped one is killed, its error says what ffmpeg said (never its progress lines), and a
// long encode that is moving is never taken for a stalled one. Read as a stream (streamFfmpeg), its output waits for
// its reader instead of piling up in memory, and a reader that stops early ends it.
import { ChildProcess } from 'node:child_process';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { home } from '../ops/projects.ts';
import { setMemoryCap, UI_GIB } from '../ops/memory.ts';
import { holdPlace } from '../ops/proxy-jobs.ts';
import { reservedMiB } from '../ops/memory-ledger.ts';
import { holdMemory, holdPages, poolState } from '../ops/memory-lease.ts';
import { startFfmpeg, ffmpegSync, withFfmpegBudget, FfmpegError, ffmpeg, runFfmpeg, streamFfmpeg, checkSoftware, listEncoders } from '../ops/ffmpeg.ts';
import { coresIn, fastCores } from '../ops/power-throttling.ts';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ffmpeg-run-'));
/** A silent ffprobe double, even on machines with no shell or /proc. */
const silent = path.join(dir, process.platform === 'win32' ? 'ffprobe.exe' : 'ffprobe');
try {
  fs.linkSync(process.execPath, silent);
} catch {
  fs.copyFileSync(process.execPath, silent);
}
const wait = ['-e', 'setInterval(() => {}, 1000)'];
const alive = (pid: number) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};

test('a run that shows no progress is ended, and fails saying so', async () => {
  const t = Date.now();
  await assert.rejects(runFfmpeg(silent, wait, { stallMs: 300 }), (e: Error) => e instanceof FfmpegError && /no progress/.test(e.message));
  assert.ok(Date.now() - t < 5000);
});

test('a stopped run fails with the reason it was stopped for, also one stopped before it started', async () => {
  const stop = new AbortController();
  const run = runFfmpeg(silent, wait, { signal: stop.signal });
  setTimeout(() => stop.abort(new Error('the preview moved on')), 50);
  await assert.rejects(run, /the preview moved on/);
  await assert.rejects(runFfmpeg(silent, [], { signal: AbortSignal.abort(new Error('before it started')) }), /before it started/);
});

test('a stop kills the process', async () => {
  const stop = new AbortController();
  const pidFile = path.join(dir, 'pid');
  const run = runFfmpeg(silent, ['-e', `require('node:fs').writeFileSync(process.argv[1], String(process.pid)); ${wait[1]}`, pidFile], { signal: stop.signal });
  const end = Date.now() + 5000;
  let pid = 0;
  while (!pid && Date.now() < end) {
    await new Promise((r) => setTimeout(r, 25));
    if (fs.existsSync(pidFile)) pid = Number(fs.readFileSync(pidFile, 'utf8'));
  }
  assert.ok(pid && alive(pid));
  stop.abort(new Error('stopped'));
  await assert.rejects(run, /stopped/);
  assert.ok(!alive(pid));
});

test('a background run is below the Studio, and Windows does not throttle its power', async () => {
  const stop = new AbortController();
  const pidFile = path.join(dir, 'background-pid');
  const run = runFfmpeg(silent, ['-e', `require('node:fs').writeFileSync(process.argv[1], String(process.pid)); ${wait[1]}`, pidFile], {
    signal: stop.signal,
    background: true,
  });
  const failed = assert.rejects(run, /read/);
  const end = Date.now() + 5000;
  while (!(fs.existsSync(pidFile) && fs.readFileSync(pidFile, 'utf8')) && Date.now() < end) await new Promise((r) => setTimeout(r, 25));
  const pid = Number(fs.readFileSync(pidFile, 'utf8'));
  const { PRIORITY_LOW, PRIORITY_BELOW_NORMAL } = os.constants.priority;
  try {
    // the lowest class on Windows starves beside other programs (#2396)
    assert.equal(os.getPriority(pid), Math.max(os.getPriority(), process.platform === 'win32' ? PRIORITY_BELOW_NORMAL : PRIORITY_LOW));
    if (process.platform === 'win32') {
      // @ts-ignore Node's FFI is an experiment its types may lack
      const { functions: k } = (await import('node:ffi')).dlopen('kernel32.dll', {
        OpenProcess: { arguments: ['u32', 'i32', 'u32'], return: 'pointer' },
        CloseHandle: { arguments: ['pointer'], return: 'i32' },
        GetProcessInformation: { arguments: ['pointer', 'i32', 'buffer', 'u32'], return: 'i32' },
        GetSystemCpuSetInformation: { arguments: ['buffer', 'u32', 'buffer', 'pointer', 'u32'], return: 'i32' },
        GetProcessDefaultCpuSets: { arguments: ['pointer', 'buffer', 'u32', 'buffer'], return: 'i32' },
      });
      const child = k.OpenProcess(0x1000, 0, pid); // PROCESS_QUERY_LIMITED_INFORMATION
      const state = Buffer.alloc(12);
      state.writeUInt32LE(1, 0);
      const read = k.GetProcessInformation(child, 4, state, state.length);
      const [sets, kept, length] = [Buffer.alloc(65536), Buffer.alloc(4096), Buffer.alloc(4)];
      assert.ok(k.GetSystemCpuSetInformation(sets, sets.length, length, 0n, 0));
      const cores = coresIn(sets.subarray(0, length.readUInt32LE()));
      assert.equal(cores.length, os.cpus().length);
      assert.ok(k.GetProcessDefaultCpuSets(child, kept, kept.length / 4, length));
      k.CloseHandle(child);
      const ids = Array.from({ length: length.readUInt32LE() }, (_, n) => kept.readUInt32LE(n * 4));
      assert.deepEqual(ids.sort(), fastCores(cores).sort());
      assert.ok(read);
      // decided for the process (control), and decided as not throttled (state)
      assert.deepEqual([state.readUInt32LE(4), state.readUInt32LE(8)], [1, 0]);
    }
  } finally {
    stop.abort(new Error('read'));
    await failed;
  }
});

test('a background run is kept to the fast cores only where the computer has enough of them', () => {
  const cores = (...speeds: number[]) => speeds.map((speed, n) => ({ id: 256 + n, speed }));
  const [fast, slow] = [Array(6).fill(1), Array(4).fill(0)];
  assert.deepEqual(fastCores(cores(...fast, ...slow)), [256, 257, 258, 259, 260, 261]);
  assert.deepEqual(fastCores(cores(...fast)), [], 'cores that are alike');
  assert.deepEqual(fastCores(cores(1, 1, ...slow)), [], 'the drawing needs the two fast ones');
  assert.deepEqual(fastCores([]), []);
  // entries as Windows lays them out: each says its length, which a later Windows may grow
  const entry = (length: number, id: number, speed: number) => {
    const b = Buffer.alloc(length);
    b.writeUInt32LE(length, 0);
    b.writeUInt32LE(id, 8);
    b[18] = speed;
    return b;
  };
  assert.deepEqual(coresIn(Buffer.concat([entry(32, 256, 1), entry(40, 257, 0), entry(32, 258, 1)])), [
    { id: 256, speed: 1 },
    { id: 257, speed: 0 },
    { id: 258, speed: 1 },
  ]);
  assert.deepEqual(coresIn(Buffer.alloc(32)), [], 'an entry of no length ends it');
});

test('split progress lines count once and a repeated frame cannot hold a slot forever', async () => {
  const frames: number[] = [];
  const report = "process.stderr.write('fra'); setTimeout(() => { process.stderr.write('me=1\\n'); setInterval(() => console.error('frame=1'), 25) }, 25)";
  await assert.rejects(runFfmpeg(silent, ['-e', report], { stallMs: 1000, progress: (frame) => frames.push(frame) }), /no progress/);
  assert.deepEqual(frames, [1]);
});

test('a long encode that is moving is not ended; a failing one says what ffmpeg said, not its progress', async (t) => {
  try {
    ffmpeg();
  } catch {
    return t.skip('no ffmpeg here');
  }
  // 4 s of film read at its own pace (-re): a run longer than its 1.5 s stall window, its progress every half second
  const out = path.join(dir, 'moving.mp4');
  const frames: number[] = [];
  await runFfmpeg(ffmpeg(), ['-v', 'error', '-y', '-re', '-f', 'lavfi', '-i', 'testsrc2=s=320x240:r=30:d=4', '-c:v', 'libx264', '-preset', 'ultrafast', out], {
    stallMs: 1500,
    progress: (frame) => frames.push(frame),
  });
  assert.equal(frames.at(-1), 120);
  assert.ok(fs.statSync(out).size > 0);
  await assert.rejects(runFfmpeg(ffmpeg(), ['-v', 'error', '-i', path.join(dir, 'missing.mov'), '-f', 'null', '-']), (e: Error) => {
    assert.match(e.message, /missing\.mov/);
    assert.doesNotMatch(e.message, /^\w+=/m);
    return true;
  });
});

test('hardware startup is bounded until the first positive frame, independently of the stall window', async () => {
  await assert.rejects(runFfmpeg(silent, ['-e', "console.error('frame=0'); setInterval(() => {}, 1000)"], { firstFrameMs: 500 }), /encoder did not start/);
  await runFfmpeg(silent, ['-e', "console.error('frame=1'); setTimeout(() => {}, 1600)"], { firstFrameMs: 1500, stallMs: 5000 });
});

/** A program that writes `mb` MiB to stdout as fast as the pipe takes it, then ends. */
const writes = (mb: number) => [
  '-e',
  `const b = Buffer.alloc(1 << 20, 7); let n = ${mb}; const go = () => { while (n > 0) { n--; if (!process.stdout.write(b)) return process.stdout.once('drain', go); } }; go();`,
];

test('a stream gives all of the output, holds back the writer while its reader is busy, and that is not a stall', async () => {
  const before = process.memoryUsage().arrayBuffers;
  let got = 0;
  let most = 0;
  let first = true;
  for await (const d of streamFfmpeg(silent, writes(64), { stallMs: 300 })) {
    got += d.length;
    if (first) {
      first = false;
      // busy longer than the stall window: the writer is waiting on us, not stuck
      await new Promise((r) => setTimeout(r, 800));
      most = process.memoryUsage().arrayBuffers - before;
    }
  }
  assert.equal(got, 64 << 20);
  assert.ok(most < 16 << 20, `at most a few MiB waits for the reader, not the 64 MiB written (${most >> 20} MiB)`);
});

test('a reader that stops early ends the writer', async () => {
  const pidFile = path.join(dir, 'stream-pid');
  const forever = `require('node:fs').writeFileSync(process.argv[1], String(process.pid)); const b = Buffer.alloc(65536); const go = () => { while (process.stdout.write(b)); process.stdout.once('drain', go); }; go();`;
  for await (const d of streamFfmpeg(silent, ['-e', forever, pidFile])) {
    assert.ok(d.length > 0);
    break;
  }
  const pid = Number(fs.readFileSync(pidFile, 'utf8'));
  assert.ok(pid > 0 && !alive(pid));
});

test('a stream that fails says so after what it gave', async () => {
  const got: Buffer[] = [];
  await assert.rejects(
    (async () => {
      for await (const d of streamFfmpeg(silent, ['-e', "process.stdout.write('partial', () => { console.error('broken input'); process.exit(3) })"]))
        got.push(d);
    })(),
    (e: Error) => e instanceof FfmpegError && /broken input/.test(e.message),
  );
  assert.equal(Buffer.concat(got).toString(), 'partial');
});

test.afterEach(async () => {
  assert.equal(reservedMiB(), 0);
  assert.equal(poolState().held, 0);
  const ledger = path.join(home(), 'memory');
  if (!fs.existsSync(ledger)) return;
  // a refused borrower says for a few seconds that it waits (`wantBriefly`)
  const end = Date.now() + 5000;
  while (fs.readdirSync(ledger).some((n) => n.endsWith('.want')) && Date.now() < end) await new Promise((r) => setTimeout(r, 25));
  assert.deepEqual(fs.readdirSync(ledger), []);
});

test('independent calls overlap a prepaid decoder and release on close or failed start', async () => {
  const own = path.join(home(), 'memory', process.pid + '.json');
  const release = holdMemory(0.5)!;
  const stop = new AbortController();
  const run = () => runFfmpeg(silent, wait, { signal: stop.signal });
  const runs = [withFfmpegBudget(run), run(), run()];
  try {
    assert.equal(reservedMiB(), 0);
    assert.equal(poolState().held, 0.7);
    assert.equal(JSON.parse(fs.readFileSync(own, 'utf8')).mib, 716);
    await assert.rejects(runFfmpeg(path.join(dir, 'missing'), []), /ENOENT/);
    assert.equal(reservedMiB(), 0);
  } finally {
    stop.abort();
    await Promise.allSettled(runs);
    release();
  }
  assert.equal(fs.existsSync(own), false);
});

test('a synchronous child sees its reservation until it exits', () => {
  const own = path.join(home(), 'memory', process.pid + '.json');
  const result = ffmpegSync(process.execPath, ['-e', "console.log(require('fs').readFileSync(process.argv[1], 'utf8'))", own], { encoding: 'utf8' });
  assert.equal(result.status, 0, result.stderr);
  assert.equal(JSON.parse(result.stdout).mib, 512);
  assert.throws(() => ffmpegSync('bad\0path', []));
  assert.equal(fs.existsSync(own), false);
});

test('child accounting monkey covers start, probe, prepaid, error, close and repeated close', async () => {
  const actions = ['start', 'probe', 'prepaid', 'error', 'close', 'repeat'] as const;
  const seen = new Set<string>();
  let seed = 2102;
  const pick = (n: number) => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) >>> 8) % n;
  const live: { child: ChildProcess; cost: number }[] = [];
  const own = path.join(home(), 'memory', process.pid + '.json');
  const check = () => {
    const expected = live.reduce((sum, x) => sum + x.cost, 0);
    assert.equal(reservedMiB(), 0);
    assert.equal(fs.existsSync(own) ? JSON.parse(fs.readFileSync(own, 'utf8')).mib : 0, expected);
  };
  try {
    for (let i = 0; i < 96; i++) {
      const action = actions[pick(live.length ? actions.length : 3)];
      seen.add(action);
      if (action === 'error') live[pick(live.length)].child.emit('error', new Error('kill failed'));
      else if (action === 'close' || action === 'repeat') {
        const [{ child }] = live.splice(pick(live.length), 1);
        child.emit('close', 1);
        if (action === 'repeat') child.emit('close', 1);
      } else {
        const child = new ChildProcess();
        child.on('error', () => {});
        const start = async () => startFfmpeg(action === 'probe' ? 'ffprobe' : 'ffmpeg', () => child);
        if (action === 'prepaid') await withFfmpegBudget(start);
        else await start();
        live.push({ child, cost: action === 'prepaid' ? 0 : action === 'probe' ? 102 : 512 });
      }
      check();
    }
    assert.deepEqual(seen, new Set(actions));
  } finally {
    while (live.length) live.pop()!.child.emit('close', 0);
    check();
  }
});

test('the Web alias preserves the job and refuses native media work', async () => {
  const web = await import('../web/src/ffmpeg.ts');
  assert.equal(new web.FfmpegMemoryError('ffprobe', 'refused').code, 'media/memory');
  assert.equal(await web.withFfmpegBudget(async () => 42), 42);
  assert.equal(web.ffmpegSync('ffprobe', ['unread.mp4']).status, 1);
  assert.throws(() => web.ffmpegSync('ffmpeg', []), /browser tab/);
  await assert.rejects(web.runFfmpeg('ffmpeg', []), /browser tab/);
  assert.throws(() => web.startFfmpeg('ffmpeg', () => 'unused'), /browser tab/);
});

test('a running encoder reduces local page grants and close restores the same capacity', () => {
  const pages = () => {
    const lease = holdPages('page', 10, 3.5);
    lease.release();
    return lease.n;
  };
  const before = pages();
  const encoder = startFfmpeg('ffmpeg', () => new ChildProcess());
  try {
    assert.equal(pages(), 3);
  } finally {
    encoder.emit('close', 0);
  }
  assert.equal(pages(), before);
  assert.equal(poolState().held, 0);
});

/** The device's one ffmpeg and one ffprobe past the pool, held by work of this process. */
const occupy = () => {
  const children = ['ffmpeg', 'ffprobe'].map((cmd) => startFfmpeg(cmd, () => new ChildProcess()));
  return () => children.forEach((c) => c.emit('close', 0));
};

test('an empty pool refuses ordinary work before spawn and only covers one decoder per requested place', { timeout: 5000 }, async (t) => {
  setMemoryCap(UI_GIB);
  t.after(() => setMemoryCap(0));
  const leavePlaces = occupy();
  t.after(leavePlaces);
  assert.equal(reservedMiB(), 614);
  const marker = path.join(dir, 'unexpected');
  const args = ['-e', "require('fs').writeFileSync(process.argv[1], '')", marker];
  assert.throws(() => ffmpegSync(process.execPath, args), /Not enough memory/);
  await assert.rejects(runFfmpeg(silent, args, { stallMs: 100 }), /Not enough memory/);
  assert.equal(fs.existsSync(marker), false);
  const stop = new AbortController();
  const leave = await holdPlace({ gib: 0.5, signal: stop.signal });
  try {
    assert.equal(reservedMiB(), 614 + 512);
    assert.equal(poolState().held, 1.1);
    await withFfmpegBudget(async () => {
      const run = runFfmpeg(silent, wait, { signal: stop.signal });
      try {
        await withFfmpegBudget(async () => assert.rejects(runFfmpeg(silent, args, { stallMs: 100 }), /Not enough memory/));
      } finally {
        stop.abort(new Error('cancel decoder'));
        await assert.rejects(run, /cancel decoder/);
      }
      assert.equal(ffmpegSync(process.execPath, ['-e', '']).status, 0);
    });
    assert.equal(fs.existsSync(marker), false);
    leavePlaces();
    assert.equal(reservedMiB(), 512);
    setMemoryCap(UI_GIB + 0.5625);
    const release = holdMemory(0.0625);
    assert.ok(release);
    try {
      assert.equal(holdMemory(0.0625), undefined);
    } finally {
      release();
    }
  } finally {
    leave();
    leave();
  }
});

test('a throwing launcher or progress callback leaves no claim or child', async () => {
  assert.throws(
    () =>
      startFfmpeg('ffmpeg', () => {
        throw new Error('launch failed');
      }),
    /launch failed/,
  );
  await assert.rejects(
    runFfmpeg(silent, ['-e', "console.error('frame=1'); setInterval(() => {}, 1000)"], {
      progress: () => {
        throw new Error('reader failed');
      },
    }),
    /reader failed/,
  );
});

test('budget refusal leaves the existing render intact and gives the Studio a retryable error', async (t) => {
  const { Renderer } = await import('../ops/render.ts');
  const { Project } = await import('../ops/project.ts');
  fs.writeFileSync(path.join(dir, 'moga.json'), '{}');
  const project = new Project(dir);
  t.mock.method(project, 'compiled', () => ({ meta: { width: 16, height: 16, fps: 24 } }));
  const renderer = new Renderer(project);
  t.after(() => renderer.close());
  const out = path.join(dir, 'keep.mp4');
  fs.writeFileSync(out, 'previous');
  const acquire = renderer.encoderR.bind(renderer);
  let partial = '';
  t.mock.method(renderer, 'encoderR', (file: string, fps: number, fast: boolean) => {
    partial = file;
    fs.writeFileSync(file, 'incomplete');
    return acquire(file, fps, fast, undefined, { size: { w: 320, h: 180 } });
  });
  setMemoryCap(UI_GIB);
  t.after(() => setMemoryCap(0));
  // another export has the one place an export has past the pool
  const { holdFfmpeg } = await import('../ops/ffmpeg.ts');
  const film = holdFfmpeg('ffmpeg');
  t.after(film.release);
  const range = { fromFrame: 0, toFrame: 1, frames: 1, from: 0, to: 1 / 24 };
  const job = renderer.start('render', {}, () => renderer.videoE({ composition: 'one' }, { out, range }));
  const failed = await renderer.wait(job.id);
  film.release();
  assert.equal(failed.status, 'failed');
  assert.match(failed.error!, /Not enough memory/);
  assert.match(partial, /\.partial\.mp4$/);
  assert.equal(fs.existsSync(partial), false);
  assert.equal(fs.readFileSync(out, 'utf8'), 'previous');
  assert.equal(failed.code, 'media/memory');
});

test('an expired decoder scope cannot spend its place after the job returns', async (t) => {
  setMemoryCap(UI_GIB);
  t.after(() => setMemoryCap(0));
  const leavePlaces = occupy();
  t.after(leavePlaces);
  const gate = new Promise<void>((resolve) => setImmediate(resolve));
  let late!: Promise<string>;
  await withFfmpegBudget(async () => {
    late = gate.then(() => runFfmpeg(silent, ['-e', ''], { stallMs: 100 }));
  });
  await assert.rejects(late, /Not enough memory/);
  leavePlaces();
  setMemoryCap(UI_GIB + 1);
  assert.equal(await runFfmpeg(silent, ['-e', 'process.stdout.write("ok")']), 'ok');
});

test('budget refusal does not stick to media facts or an explicitly requested proxy format', async (t) => {
  const { default: child } = await import('node:child_process');
  const { syncBuiltinESMExports } = await import('node:module');
  const { probeMedia, readAhead } = await import('../ops/media-read.ts');
  const { PROXY_OPERATIONS } = await import('../ops/registry/proxy.ts');
  const settings = PROXY_OPERATIONS.find((op) => op.name === 'proxy_settings')!;
  const ctx = { project: { dir }, surface: 'cli' } as Parameters<typeof settings.run>[0];
  const file = path.join(dir, 'tiny.mp4');
  fs.writeFileSync(file, '');
  const original = process.env.MOGA_GPU;
  process.env.MOGA_GPU = path.join(dir, 'unused');
  const reader = path.join(dir, process.platform === 'win32' ? 'moga-media.exe' : 'moga-media');
  fs.linkSync(silent, reader);
  const spawn = child.spawn;
  const fake = t.mock.method(child, 'spawn', (cmd: string, args: string[]) => {
    assert.equal(cmd, 'ffmpeg');
    fs.writeFileSync(args.at(-1)!, '');
    return spawn(process.execPath, ['-e', ''], { windowsHide: true });
  });
  const probe = t.mock.method(child, 'spawnSync', () => ({ status: 0, stdout: '{"format":{"duration":"2"}}' }));
  syncBuiltinESMExports();
  t.after(() => {
    fake.mock.restore();
    probe.mock.restore();
    syncBuiltinESMExports();
    if (original === undefined) delete process.env.MOGA_GPU;
    else process.env.MOGA_GPU = original;
    setMemoryCap(0);
  });
  setMemoryCap(UI_GIB);
  const leavePlaces = occupy();
  t.after(leavePlaces);
  await readAhead([file]);
  assert.throws(() => probeMedia(file), /Not enough memory/);
  const available = async () => (await settings.run(ctx, {})) as { formats: { prores: boolean } };
  assert.equal((await available()).formats.prores, false);
  const select = async () => settings.run(ctx, { format: 'prores' });
  await assert.rejects(select(), /Not enough memory/);
  assert.equal(fake.mock.callCount(), 0);
  assert.equal(probe.mock.callCount(), 0);
  leavePlaces();
  setMemoryCap(UI_GIB + 1);
  assert.equal(probeMedia(file).duration, 2);
  assert.equal(probeMedia(file).duration, 2);
  assert.equal(probe.mock.callCount(), 1);
  await select();
  assert.equal((await available()).formats.prores, true);
  assert.equal(fake.mock.callCount(), 2);
});

test('budget refusal at the final probe leaves the completed video available', async (t) => {
  const { RENDER_OPERATIONS } = await import('../ops/registry/render.ts');
  const { Renderer } = await import('../ops/render.ts');
  const { Project } = await import('../ops/project.ts');
  fs.writeFileSync(path.join(dir, 'moga.json'), '{}');
  const project = new Project(dir);
  t.mock.method(project, 'pin', () => 'one');
  t.mock.method(project, 'compiled', () => ({ frames: 1, meta: { fps: 24 } }));
  const renderer = new Renderer(project);
  t.after(() => renderer.close());
  const out = path.join(dir, 'done.mp4');
  t.mock.method(renderer, 'run', async () => {
    fs.writeFileSync(out, 'done');
    return [{ out }];
  });
  const render = RENDER_OPERATIONS.find((op) => op.name === 'render')!;
  const ctx = { project, renderer, outDir: dir } as Parameters<typeof render.run>[0];
  setMemoryCap(UI_GIB);
  t.after(() => setMemoryCap(0));
  const leavePlaces = occupy();
  t.after(leavePlaces);
  const result = await render.run(ctx, { composition: 'one', out, workers: 1 });
  leavePlaces();
  assert.equal(fs.readFileSync(out, 'utf8'), 'done');
  const { check } = result as import('../core/render-rpc.ts').RenderedVideo;
  assert.equal(check.playable, null);
  assert.ok('error' in check);
  assert.match(check.error, /Not enough memory/);
});

test('five encoders or eight simultaneous page requests share a single emergency grant', (t) => {
  setMemoryCap(4);
  t.after(() => setMemoryCap(0));
  const children = Array.from({ length: 5 }, () => startFfmpeg('ffmpeg', () => new ChildProcess()));
  const first = holdPages('page', 3);
  try {
    for (let n = 1; n < 5; n++) assert.throws(() => holdPages('page', 3), { code: 'media/memory' });
    assert.equal(reservedMiB(), 973);
    children.push(startFfmpeg('ffmpeg', () => new ChildProcess())); // the device's one past the pool
    assert.equal(reservedMiB(), 973 + 512);
    assert.throws(() => startFfmpeg('ffmpeg', () => assert.fail('unexpected launch')), { code: 'media/memory' });
    for (const child of children.slice(0, 4)) child.emit('close', 1);
    const retry = startFfmpeg('ffmpeg', () => new ChildProcess());
    retry.emit('close', 0);
  } finally {
    for (const child of children) child.emit('close', 1);
    first.release();
  }
  const pages = Array.from({ length: 3 }, () => holdPages('page', 1));
  try {
    for (let i = 3; i < 8; i++) assert.throws(() => holdPages('page', 1), { code: 'media/memory' });
    assert.equal(reservedMiB(), 973);
  } finally {
    for (const lease of pages) lease.release();
  }
  assert.equal(poolState().held, 0);
});

test('a codec and size no software encoder here writes is refused with what to export instead', () => {
  const app = new Set(['libopenh264', 'prores_aw', 'h264_nvenc']); // the Linux app's ffmpeg, which has no GPL part
  checkSoftware('h264', 4096, 2304, app);
  checkSoftware('h264', 2160, 4096, app);
  checkSoftware('prores', 7680, 4320, app);
  assert.throws(() => checkSoftware('h264', 4096, 2306, app), /export a smaller size/);
  assert.throws(() => checkSoftware('h265', 1920, 1080, app), /export H\.264$/);
  const full = new Set(['libx264', 'libx265', 'libopenh264']);
  checkSoftware('h264', 7680, 4320, full);
  checkSoftware('h265', 7680, 4320, full);
});

test(
  'an ffmpeg that cannot list its encoders fails with its own words, and is asked again',
  { skip: process.platform === 'win32' && 'the double is a shell script' },
  () => {
    const double = path.join(dir, 'ffmpeg-double');
    const says = (script: string) => fs.writeFileSync(double, `#!/bin/sh\n${script}\n`, { mode: 0o755 });
    says('echo "libva.so.2: cannot open" >&2; exit 127');
    assert.throws(() => listEncoders(double), /could not list its encoders: libva\.so\.2: cannot open/);
    says('echo " V....D libopenh264  x"');
    assert.ok(listEncoders(double).has('libopenh264'));
  },
);
