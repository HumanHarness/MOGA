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
import { askedFor, LADDER_BASE, ladderOf, nextAsk, slotsOf, stepOf, type FileLadder } from '../core/clip-stills.ts';
import { clipStills, clipStrip, passArgs, stillArgs, stillSource, stripsDir } from '../ops/clip-stills.ts';
import { createContext } from '../ops/context.ts';
import { makeProxy } from '../ops/proxy.ts';
import { tmpProject } from './helpers.ts';
import { setMemoryCap } from '../ops/memory.ts';
import { poolState } from '../ops/memory-lease.ts';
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
    new Set(slotsOf(long, { width: 3600 / perPx, from: 0, speed: 1, perPx, slot: 50, shown }).map((s) => s.asked.t));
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

test('an ask is key frames alone while any are owed, else the grid points one key frame leads to (#2920)', () => {
  const owed = [
    { t: 5.5, key: false },
    { t: 4, key: true },
    { t: 4.75, key: false },
    { t: 9, key: false },
    { t: 8, key: true },
    { t: 5.25, key: false },
  ];
  assert.deepEqual(nextAsk(owed, file), [
    { t: 4, key: true },
    { t: 8, key: true },
  ]);
  // with the key frames made, the most pressing grid point and those decoded from its key frame, in the order owed
  const rest = owed.filter((a) => !a.key);
  assert.deepEqual(nextAsk(rest, file), [
    { t: 5.5, key: false },
    { t: 4.75, key: false },
    { t: 5.25, key: false },
  ]);
  // key frames not known: one at a time
  assert.deepEqual(nextAsk(rest, { duration: 20 }), [{ t: 5.5, key: false }]);
});

test('grid points after one key frame decoded in one pass are the stills each decodes alone (#2920)', async () => {
  const dir = project();
  const f = path.join(dir, 'media', 'clip.mp4');
  // past a key frame, the next frame along, and the last before the next key frame
  const times = [4.25, 4.25 + 1 / 24, 5.9];
  const pass = execFileSync('ffmpeg', passArgs({ file: f }, times, 128, 72, undefined), { stdio: ['ignore', 'pipe', 'ignore'] });
  const size = 128 * 72 * 3;
  assert.equal(pass.length, times.length * size);
  for (const [i, t] of times.entries()) {
    const alone = raw(stillArgs(f, { t, key: false }, 128, 72, undefined));
    assert.ok(pass.subarray(i * size, (i + 1) * size).equals(alone), `the still at ${t} s differs from one decoded alone`);
  }
  // and clip_stills makes them so, the same as asked one by one
  const out = path.join(dir, 'out');
  const one = path.join(dir, 'one');
  const asked = times.map((t) => ({ t, key: false }));
  const together = await clipStills(dir, out, 'media/clip.mp4', asked, 56);
  const alone = [];
  for (const a of asked) alone.push(...(await clipStills(dir, one, 'media/clip.mp4', [a], 56)));
  assert.deepEqual(
    together.map((s) => fs.readFileSync(s.file)),
    alone.map((s) => fs.readFileSync(s.file)),
  );
});

test('a frame held past several grid points gives each of them its still in one pass, as each decodes alone (#2920)', async () => {
  // a screen recording's pause: 30 fps on average about 24, with no frame between 2.02 and 3.48 s and one key frame
  const dir = tmpProject();
  const f = path.join(dir, 'media', 'held.mp4');
  fs.mkdirSync(path.dirname(f), { recursive: true });
  execFileSync('ffmpeg', [
    '-v',
    'error',
    '-f',
    'lavfi',
    '-i',
    'testsrc2=size=320x180:rate=30',
    '-t',
    '8',
    '-vf',
    "select='not(between(t\\,2.02\\,3.48))'",
    '-fps_mode',
    'vfr',
    '-c:v',
    'libx264',
    '-g',
    '600',
    '-pix_fmt',
    'yuv420p',
    f,
  ]);
  const asked = [1.75, 2.25, 2.75, 3.25, 3.75, 4.25, 4.75].map((t) => ({ t, key: false }));
  const together = await clipStills(dir, path.join(dir, 'out'), 'media/held.mp4', asked, 56);
  const alone = [];
  for (const a of asked) alone.push(...(await clipStills(dir, path.join(dir, 'one'), 'media/held.mp4', [a], 56)));
  assert.equal(together.length, asked.length);
  for (const [i, s] of together.entries())
    assert.ok(fs.readFileSync(s.file).equals(fs.readFileSync(alone[i]!.file)), `the still at ${s.t} s differs from one decoded alone`);
});

test('grid points of a file on a coarse clock get the frame each decodes alone, in one pass (#2920)', async () => {
  // a clock of 1/25 s: `-ss` rounds a time to its nearest tick, so the frame it keeps can lie before the time
  const dir = tmpProject();
  const f = path.join(dir, 'media', 'c25.mp4');
  fs.mkdirSync(path.dirname(f), { recursive: true });
  execFileSync('ffmpeg', [
    '-v',
    'error',
    '-f',
    'lavfi',
    '-i',
    'testsrc2=s=320x180:r=25:d=8',
    '-c:v',
    'libx264',
    '-bf',
    '2',
    '-g',
    '600',
    '-pix_fmt',
    'yuv420p',
    '-video_track_timescale',
    '25',
    f,
  ]);
  for (const [k, times] of [
    [1.25, 1.5, 1.75, 2],
    [1.375, 1.625, 1.875, 2.125],
    [1.125, 1.25, 1.375, 1.5, 1.625],
  ].entries()) {
    const asked = times.map((t) => ({ t, key: false }));
    const together = await clipStills(dir, path.join(dir, `out${k}`), 'media/c25.mp4', asked, 56);
    const alone = [];
    for (const a of asked) alone.push(...(await clipStills(dir, path.join(dir, `one${k}`), 'media/c25.mp4', [a], 56)));
    assert.equal(together.length, asked.length);
    for (const [i, s] of together.entries())
      assert.ok(fs.readFileSync(s.file).equals(fs.readFileSync(alone[i]!.file)), `the still at ${s.t} s differs from one decoded alone`);
  }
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

function variableClip(colors: number[][], pts: string) {
  const dir = tmpProject();
  const src = 'media/variable.mp4';
  const f = path.join(dir, src);
  fs.mkdirSync(path.dirname(f), { recursive: true });
  const frames = Buffer.concat(colors.map((rgb) => Buffer.alloc(32 * 32 * 3, Buffer.from(rgb))));
  execFileSync(
    'ffmpeg',
    [
      '-v',
      'error',
      '-f',
      'rawvideo',
      '-pix_fmt',
      'rgb24',
      '-s',
      '32x32',
      '-r',
      '100',
      '-i',
      'pipe:0',
      '-vf',
      'setpts=' + pts,
      '-fps_mode',
      'vfr',
      '-c:v',
      'libx264',
      '-g',
      '1',
      '-threads',
      '1',
      f,
    ],
    { input: frames },
  );
  return { dir, src, f };
}

test('all-key VFR stills show the frame on screen between irregular timestamps', async () => {
  // Yellow, red, green and blue at 0, 40, 170 and 200 ms.
  const { dir, src, f } = variableClip(
    [
      [255, 255, 0],
      [255, 0, 0],
      [0, 255, 0],
      [0, 0, 255],
    ],
    '4*N+9*floor(N/2)-floor(N/3)',
  );
  const { ladder } = await clipStrip(dir, src);
  assert.equal(ladder.intra, 15);
  assert.deepEqual(ladder.keys, [0, 0.04, 0.17, 0.2]);
  const cases = [
    [0.039, 0, [1, 1, 0]],
    [0.04, 0.04, [1, 0, 0]],
    [0.169, 0.04, [1, 0, 0]],
    [0.17, 0.17, [0, 1, 0]],
    [0.18, 0.17, [0, 1, 0]],
    [0.199, 0.17, [0, 1, 0]],
    [0.2, 0.2, [0, 0, 1]],
    [0.25, 0.2, [0, 0, 1]],
    [0.49, 0.2, [0, 0, 1]],
  ] as const;
  const color = (rgb: Buffer) => [...rgb.subarray(0, 3)].map((c) => Number(c > 128));
  for (const [mid, t, pixel] of cases) {
    const ask = askedFor(ladder, mid, 0.02);
    assert.deepEqual(ask, { t, key: true });
    const rgb = raw(stillArgs(f, ask, 32, 32, undefined));
    assert.deepEqual(color(rgb), pixel, JSON.stringify({ mid, ask, rgb: [...rgb.subarray(0, 3)] }));
  }
  // Both requests used to collapse to 2/15 s. Start each order with a fresh height.
  const pair = [cases[2], cases[4]];
  for (const [index, order] of [pair, pair.toReversed()].entries()) {
    const paths = new Map<number, string>();
    for (const batch of [order, order.toReversed()]) {
      const made = await clipStills(
        dir,
        path.join(dir, 'out'),
        src,
        batch.map(([mid]) => askedFor(ladder, mid, 0.02)),
        32 + 2 * index,
      );
      assert.equal(made.length, 2);
      for (const [i, still] of made.entries()) {
        const [, t, pixel] = batch[i]!;
        assert.equal(still.t, t);
        assert.deepEqual(color(raw(['-v', 'error', '-i', still.file, '-pix_fmt', 'rgb24', '-f', 'rawvideo', 'pipe:1'])), pixel);
        if (paths.has(t)) assert.equal(paths.get(t), still.file);
        paths.set(t, still.file);
      }
    }
    assert.equal(new Set(paths.values()).size, 2);
  }
});

test('an all-key VFR clip shows the blue tail even off the average-rate grid', async () => {
  const { dir, src, f } = variableClip(
    [
      [255, 0, 0],
      [255, 0, 0],
      [0, 0, 255],
    ],
    'N*4+5*floor(N/2)',
  );
  const { ladder } = await clipStrip(dir, src);
  const rate = execFileSync('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=avg_frame_rate', '-of', 'csv=p=0', f], {
    encoding: 'utf8',
  });
  const [num, den] = rate.trim().split('/').map(Number);
  const avg = num! / den!;
  assert.equal(ladder.lastFrame, 0.13);
  assert.ok(ladder.intra);
  assert.ok(Math.abs(0.13 * avg - Math.round(0.13 * avg)) > 0.01);
  for (const strip of [ladder, ladderOf([0.13, 0, 0.04], [true, true, true], ladder.duration, avg)]) {
    const end = askedFor(strip, 0.135, 0.01);
    const rgb = raw(stillArgs(f, end, 32, 32, undefined));
    assert.equal(rgb.length, 32 * 32 * 3);
    assert.ok(rgb[2]! > 220 && rgb[0]! < 25, JSON.stringify({ strip, end, pixel: [...rgb.subarray(0, 3)] }));
    assert.deepEqual(end, { t: 0.13, key: true });
  }
});

test('a closed clip request does not start a decoder', async () => {
  const dir = project(tmpProject());
  let calls = 0;
  const result = await clipStills(dir, path.join(dir, 'out'), 'media/clip.mp4', [{ t: 0, key: true }], 56, {
    signal: AbortSignal.abort(),
    tab: async () => {
      calls++;
      throw new Error('unexpected decode');
    },
  });
  assert.deepEqual(result, []);
  assert.equal(calls, 0);
});

test('seed 2351: switch sources, scroll and zoom, cancel a batch, close and reopen', async () => {
  const dir = tmpProject();
  const out = path.join(dir, 'out');
  fs.mkdirSync(path.join(dir, 'media'), { recursive: true });
  const sources = ['media/red.mp4', 'media/blue.mp4'];
  for (const [i, src] of sources.entries()) {
    raw([
      '-v',
      'error',
      '-f',
      'lavfi',
      '-i',
      `color=${i ? 'blue' : 'red'}:s=32x32:r=25`,
      '-frames:v',
      '4',
      '-g',
      '1',
      '-c:v',
      'libx264',
      '-threads',
      '1',
      path.join(dir, src),
    ]);
  }
  let seed = 2351;
  const next = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const held = poolState().held;
  for (let step = 0; step < 12; step++) {
    // Shuffle packet order independently of the presentation order and vary the two holds.
    const pts = [0, 40, 100 + Math.floor(next() * 80), 200];
    const packetTimes = [pts[2]!, 0, 200, 40].map((t) => t / 1000);
    const variable = ladderOf(packetTimes, [true, true, true, true], 0.5, 15);
    for (const ms of [0, 40, pts[2]!, 180, 200, Math.floor(next() * 500)]) {
      const expected = pts.filter((t) => t <= ms).at(-1)! / 1000;
      assert.deepEqual(askedFor(variable, ms / 1000, 0.02), { t: expected, key: true });
    }
    const index = step % 2;
    const src = sources[index]!;
    const { ladder } = await clipStrip(dir, src);
    const width = 120 + Math.floor(next() * 200);
    const left = Math.floor((next() * width) / 2);
    const slots = slotsOf(ladder, { width, from: 0, speed: 1, perPx: ladder.duration / width, slot: 24, shown: [left, width] });
    const ask = slots.map((s) => s.asked);
    const cancel = new AbortController();
    let decoded = 0;
    const height = 32 + step * 2;
    await clipStills(dir, out, src, ask, height, {
      signal: cancel.signal,
      tab: async () => {
        decoded++;
        cancel.abort();
        throw new Error('closed during decode');
      },
    });
    assert.equal(decoded, 1);
    assert.equal(poolState().held, held);
    const [made] = await clipStills(dir, out, src, ask.slice(0, 1), height);
    assert.ok(made);
    const rgb = raw(['-v', 'error', '-i', made.file, '-pix_fmt', 'rgb24', '-f', 'rawvideo', 'pipe:1']);
    assert.ok(rgb[index * 2]! > 220 && rgb[2 - index * 2]! < 25);
    assert.equal(poolState().held, held);
  }
});
