// ffmpeg and ffprobe in the background (ops/ffmpeg.ts runFfmpeg): a run that stops making progress is ended instead of
// holding its queue for ever, a stopped one is killed, its error says what ffmpeg said (never its progress lines), and a
// long encode that is moving is never taken for a stalled one. Read as a stream (streamFfmpeg), its output waits for
// its reader instead of piling up in memory, and a reader that stops early ends it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { FfmpegError, ffmpeg, runFfmpeg, streamFfmpeg } from '../ops/ffmpeg.ts';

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

test('a background run is below the Studio, and Windows may not hold it to the efficiency cores', async () => {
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
      });
      const child = k.OpenProcess(0x1000, 0, pid); // PROCESS_QUERY_LIMITED_INFORMATION
      const state = Buffer.alloc(12);
      state.writeUInt32LE(1, 0);
      const read = k.GetProcessInformation(child, 4, state, state.length);
      k.CloseHandle(child);
      assert.ok(read);
      // decided for the process (control), and decided as not throttled (state)
      assert.deepEqual([state.readUInt32LE(4), state.readUInt32LE(8)], [1, 0]);
    }
  } finally {
    stop.abort(new Error('read'));
    await failed;
  }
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
