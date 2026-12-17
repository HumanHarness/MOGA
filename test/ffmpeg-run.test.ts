// ffmpeg and ffprobe in the background (ops/ffmpeg.ts runFfmpeg): a run that stops making progress is ended instead of
// holding its queue for ever, a stopped one is killed, its error says what ffmpeg said (never its progress lines), and a
// long encode that is moving is never taken for a stalled one.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { FfmpegError, ffmpeg, runFfmpeg } from '../ops/ffmpeg.ts';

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
