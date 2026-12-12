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
/** A shell script standing in for ffmpeg: never ends, and never says anything. */
const silent = path.join(dir, 'silent-ffmpeg');
fs.writeFileSync(silent, '#!/bin/sh\nwhile :; do sleep 1; done\n', { mode: 0o755 });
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
  await assert.rejects(runFfmpeg(silent, [], { stallMs: 300 }), (e: Error) => e instanceof FfmpegError && /no progress/.test(e.message));
  assert.ok(Date.now() - t < 5000);
});

test('a stopped run fails with the reason it was stopped for, also one stopped before it started', async () => {
  const stop = new AbortController();
  const run = runFfmpeg(silent, [], { signal: stop.signal });
  setTimeout(() => stop.abort(new Error('the preview moved on')), 50);
  await assert.rejects(run, /the preview moved on/);
  await assert.rejects(runFfmpeg(silent, [], { signal: AbortSignal.abort(new Error('before it started')) }), /before it started/);
});

test('a stop kills the process', async () => {
  const stop = new AbortController();
  const pids = () =>
    fs
      .readdirSync('/proc')
      .filter((d) => /^\d+$/.test(d))
      .filter((d) => {
        try {
          return fs.readFileSync(`/proc/${d}/cmdline`, 'utf8').includes(silent);
        } catch {
          return false;
        }
      })
      .map(Number);
  if (!fs.existsSync('/proc')) return;
  const run = runFfmpeg(silent, [], { signal: stop.signal });
  await new Promise((r) => setTimeout(r, 200));
  const [pid] = pids();
  assert.ok(pid && alive(pid));
  stop.abort(new Error('stopped'));
  await assert.rejects(run, /stopped/);
  await new Promise((r) => setTimeout(r, 100));
  assert.ok(!alive(pid) || !pids().includes(pid));
});

test('a long encode that is moving is not ended; a failing one says what ffmpeg said, not its progress', async (t) => {
  try {
    ffmpeg();
  } catch {
    return t.skip('no ffmpeg here');
  }
  // 4 s of film read at its own pace (-re): a run longer than its 1.5 s stall window, its progress every half second
  const out = path.join(dir, 'moving.mp4');
  await runFfmpeg(ffmpeg(), ['-v', 'error', '-y', '-re', '-f', 'lavfi', '-i', 'testsrc2=s=320x240:r=30:d=4', '-c:v', 'libx264', '-preset', 'ultrafast', out], {
    stallMs: 1500,
  });
  assert.ok(fs.statSync(out).size > 0);
  await assert.rejects(runFfmpeg(ffmpeg(), ['-v', 'error', '-i', path.join(dir, 'missing.mov'), '-f', 'null', '-']), (e: Error) => {
    assert.match(e.message, /missing\.mov/);
    assert.doesNotMatch(e.message, /^\w+=/m);
    return true;
  });
});
