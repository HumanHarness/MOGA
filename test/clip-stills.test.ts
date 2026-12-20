// The stills along video clips on the timeline (#2164, core/clip-stills.ts, ops/clip-stills.ts): which times a clip's
// slots ask for, how zooming and scrolling ask for times already made, the stills made from key frames alone and kept,
// that a ready proxy is read in their place, and that the work waits behind anything more pressing in the heavy-job queue (ops/proxy-jobs.ts, class later).
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { setImmediate as tick } from 'node:timers/promises';
import { askedFor, LADDER_BASE, ladderOf, msOf, slotsOf, stepOf, type FileLadder } from '../core/clip-stills.ts';
import { clipStills, clipStrip, stillArgs, stillSource, stripsDir } from '../ops/clip-stills.ts';
import { createContext } from '../ops/context.ts';
import { makeProxy } from '../ops/proxy.ts';
import { tmpProject } from './helpers.ts';
import { setMemoryCap } from '../ops/memory.ts';
import { holdPlace, proxyDemand } from '../ops/proxy-jobs.ts';

const GOP = 2;
const keys = Array.from({ length: 10 }, (_, i) => i * GOP);
const file: FileLadder = { keys, duration: 20 };

test('a slot asks for the key frame within it, else a point of a grid that doubles per zoom level', () => {
  assert.equal(stepOf(0.01), LADDER_BASE);
  assert.equal(stepOf(LADDER_BASE * 3), LADDER_BASE * 4);
  // its grid point (span 1 s: a step of 1), then a key frame within half a slot of it
  assert.deepEqual(askedFor(file, 4.3, 1), { t: 4, key: true });
  // none that near: the grid point of its level (span 0.5 s: a step of 0.5)
  assert.deepEqual(askedFor(file, 5.3, 0.5), { t: 5.5, key: false });
  // every slot of a zoom asks for a time of the level's grid, or the key frame nearest one
  assert.deepEqual(askedFor(file, 3.1, 4), askedFor(file, 4.9, 4));
  // never past the file's end
  assert.ok(askedFor(file, 40, 1).t < 20);
  // an intra-only file: every frame is a key frame
  assert.deepEqual(askedFor({ intra: 25, duration: 10 }, 1.234, 0.5), { t: 1.2, key: true });
});

test('a scroll asks again for the same times, and a zoom keeps most of what was made', () => {
  const long: FileLadder = { keys: Array.from({ length: 600 }, (_, i) => i * 6), duration: 3600 };
  const at = (perPx: number, shown: [number, number]) =>
    new Set(slotsOf(long, { width: 3600 / perPx, from: 0, speed: 1, perPx, slot: 50, shown }).map((s) => msOf(s.asked.t)));
  // scrolled by 3 slots: the slots on screen both times ask for the same times
  const a = at(0.5, [0, 1000]);
  const b = at(0.5, [150, 1150]);
  const both = [...a].filter((t) => b.has(t));
  assert.ok(both.length >= a.size - 4, `a scroll asked anew for ${a.size - both.length} of ${a.size}`);
  // zoomed in twice over: every grid point and key frame of the coarser zoom is asked again
  const coarse = at(1, [0, 2000]);
  const fine = at(0.5, [0, 4000]);
  const kept = [...coarse].filter((t) => fine.has(t)).length;
  assert.ok(kept / coarse.size >= 0.9, `zooming in reused ${kept} of ${coarse.size}`);
  // the slots nearest the playhead come first
  const near = slotsOf(long, { width: 7200, from: 0, speed: 1, perPx: 0.5, slot: 50, shown: [0, 1000], focus: 500 });
  assert.ok(Math.abs(near[0]!.left + 25 - 500) <= 25);
});

test('an exact seek at the end stops at the last presentation timestamp', () => {
  const last = 8999 / 30;
  const ladder = ladderOf([0, last, 299.9], [true, false, false], 300, 30);
  assert.deepEqual(askedFor(ladder, 299.99, 0.1), { t: last, key: false });
  assert.deepEqual(askedFor(ladderOf([0, 0.8], [true, false], 1, 30), 1, 0.25), { t: 0.8, key: false });
  assert.deepEqual(askedFor(ladderOf([0], [true], 1 / 30), 1, 0.01), { t: 0, key: true });
});

test('seed 2164: zoom and scroll near a held last frame never seek past its timestamp', () => {
  let seed = 2164;
  const next = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (const intra of [true, false]) {
    const ladder = ladderOf([0, 0.08, 0.04], [true, intra, intra], 0.8, 25);
    for (let i = 0; i < 128; i++) {
      const { t } = askedFor(ladder, next() * ladder.duration, LADDER_BASE * 2 ** (Math.floor(next() * 8) - 4));
      assert.ok(t >= 0 && t <= 0.08, String(t));
    }
  }
});

test('the ladder reads key frames, or an intra-only file', () => {
  assert.deepEqual(ladderOf([0, 1, 2, 3], [true, false, true, false], 4, 1), { keys: [0, 2], duration: 4, lastFrame: 3 });
  assert.deepEqual(ladderOf([0, 1, 2], [true, true, true], 3, 1), { intra: 1, duration: 3, lastFrame: 2 });
});

/** A 20-second clip with a key frame every 2 s, under a project's media/. */
function project(dir = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-strips-'))): string {
  fs.mkdirSync(path.join(dir, 'media'), { recursive: true });
  execFileSync('ffmpeg', [
    '-v',
    'error',
    '-f',
    'lavfi',
    '-i',
    'testsrc2=size=640x360:rate=24',
    '-t',
    '20',
    '-c:v',
    'libx264',
    '-g',
    String(24 * GOP),
    '-pix_fmt',
    'yuv420p',
    path.join(dir, 'media', 'clip.mp4'),
  ]);
  return dir;
}

const raw = (args: string[]) => execFileSync('ffmpeg', args);
const diff = (a: Buffer, b: Buffer) => a.reduce((n, v, i) => n + Math.abs(v - b[i]!), 0) / a.length;

test('the final grid point decodes a picture from a 30 fps clip', async () => {
  const dir = tmpProject();
  const f = path.join(dir, 'media', 'end.mp4');
  fs.mkdirSync(path.dirname(f), { recursive: true });
  execFileSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', 'testsrc2=size=128x72:rate=30', '-frames:v', '30', '-c:v', 'libx264', '-threads', '1', f]);
  const strip = await clipStrip(dir, 'media/end.mp4');
  const end = askedFor(strip.ladder, 0.99, 0.1);
  assert.deepEqual(end, { t: 29 / 30, key: false });
  assert.equal(raw(stillArgs(f, end, 128, 72, undefined)).length, 128 * 72 * 3);
});

test('stills come from key frames alone, the same frame an exact decode gives, and are kept', async () => {
  const dir = project();
  const out = path.join(dir, 'out');
  const strip = await clipStrip(dir, 'media/clip.mp4');
  assert.deepEqual(strip.ladder.keys, keys);
  assert.equal(strip.width, 640);
  // a key frame decoded alone is the frame an exact seek decodes (the loop filter skipped makes a little noise)
  const f = path.join(dir, 'media', 'clip.mp4');
  const fast = raw(stillArgs(f, { t: 8, key: true }, 128, 72, undefined));
  const exact = raw(['-v', 'error', '-ss', '8', '-i', f, '-frames:v', '1', '-vf', 'scale=128:72:flags=fast_bilinear,format=rgb24', '-f', 'rawvideo', 'pipe:1']);
  const after = raw([
    '-v',
    'error',
    '-ss',
    String(8 + 1 / 24),
    '-i',
    f,
    '-frames:v',
    '1',
    '-vf',
    'scale=128:72:flags=fast_bilinear,format=rgb24',
    '-f',
    'rawvideo',
    'pipe:1',
  ]);
  assert.equal(fast.length, 128 * 72 * 3);
  assert.ok(diff(fast, exact) < 1, `key still differs from its frame by ${diff(fast, exact)}`);
  assert.ok(diff(fast, after) > 2, 'the next frame is told apart');

  const asked = [
    { t: 2, key: true },
    { t: 8, key: true },
    { t: 5.5, key: false },
  ];
  const made = await clipStills(dir, out, 'media/clip.mp4', asked, 56);
  assert.deepEqual(
    made.map((s) => s.t),
    [2, 8, 5.5],
  );
  for (const s of made) {
    assert.ok(s.file.startsWith(stripsDir(out)));
    assert.equal(fs.readFileSync(s.file).subarray(8, 12).toString(), 'WEBP');
  }
  // asked again (another clip of the file, another zoom): the same files, none made again
  const stamps = made.map((s) => fs.statSync(s.file).ino);
  const again = await clipStills(dir, out, 'media/clip.mp4', asked, 56);
  assert.deepEqual(
    again.map((s) => fs.statSync(s.file).ino),
    stamps,
  );
});

test('a ready proxy is decoded in place of the file, exactly at the asked time', async (t) => {
  const dir = project(tmpProject());
  const ctx = createContext(dir);
  t.after(() => ctx.renderer.close());
  const f = path.join(dir, 'media', 'clip.mp4');
  // H.264 stays in software everywhere; only HEVC goes to a hardware decoder
  assert.deepEqual(stillSource(dir, 'media/clip.mp4', f), { file: f });
  const proxy = await makeProxy(dir, 'media/clip.mp4');
  assert.ok(proxy);
  const from = stillSource(dir, 'media/clip.mp4', f);
  assert.deepEqual(from, { file: proxy, exact: true });
  // the proxy's key frames are not the source's: a source key time between two of them is decoded to its own frame
  const at = (s: string, t: number) =>
    raw(['-v', 'error', '-ss', String(t), '-i', s, '-frames:v', '1', '-vf', 'scale=128:72:flags=fast_bilinear,format=rgb24', '-f', 'rawvideo', 'pipe:1']);
  const still = raw(stillArgs(from, { t: 4.25, key: true }, 128, 72, undefined));
  assert.ok(diff(still, at(proxy, 4.25)) < 1, 'the proxy frame at the time');
  assert.ok(diff(still, at(proxy, 4)) > 2, 'not the proxy key frame before it');
});

test('later work waits behind a job a person asked for and while playback is late, and never holds one up', async (t) => {
  t.mock.method(os, 'availableParallelism', () => 8);
  setMemoryCap(4);
  const asked = await holdPlace({ gib: 0.25, signal: new AbortController().signal });
  let started = false;
  const later = holdPlace({ gib: 0.25, signal: new AbortController().signal, class: 'later' }).then((leave) => {
    started = true;
    return leave;
  });
  for (let i = 0; i < 20; i++) await tick();
  assert.equal(started, false, 'later work started beside an asked job');
  // playback late in a window: still waiting once the asked job is done
  proxyDemand(os.tmpdir(), { window: 'w', busy: false, playing: true, late: true, clips: [] });
  asked();
  for (let i = 0; i < 20; i++) await tick();
  assert.equal(started, false, 'later work started while playback was late');
  proxyDemand(os.tmpdir(), { window: 'w', busy: false, playing: false, late: false, clips: [] });
  const leave = await later;
  // with later work running, a job a person asks for starts at once
  const next = await Promise.race([holdPlace({ gib: 0.25, signal: new AbortController().signal }), new Promise<null>((r) => setTimeout(() => r(null), 2000))]);
  assert.ok(next, 'an asked job waited behind later work');
  next();
  leave();
});
