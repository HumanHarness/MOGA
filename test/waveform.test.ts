// A sound's waveform at several resolutions (#2165, ops/waveform.ts): the pyramid of peaks and loudness, worked out from
// samples streamed a stretch at a time, kept in the footage cache by the file's content and read again from there; the
// `waveform` operation the timeline draws from; the rows that tell a clip's waveform where its sound plays; and
// find_silence reading its levels from the same peaks.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { tmpProject } from './helpers.ts';
import { project } from './tsx-cut-project.ts';
import { BIN, FACTOR, levelsFrom, pyramidBytes, pyramidOf, RATE, readPyramid, summary, TILE } from '../ops/peaks.ts';
import { ensurePeaks, forgetPeaks, keptPyramid, peaksFolder } from '../ops/waveform.ts';
import { decodePeaks } from '../ops/media-meta.ts';
import { gainAt, levelFor, meterOf, trackLevel } from '../studio/features/timeline-wave-math.ts';

/** `seconds` of a sine at `amp` (0…1), silent between `quiet` seconds, as 16-bit samples at RATE, in stretches of 1000. */
function* tone(seconds: number, amp: number, quiet: [number, number][] = []): Generator<Int16Array> {
  const n = Math.round(seconds * RATE);
  for (let a = 0; a < n; a += 1000) {
    const c = new Int16Array(Math.min(1000, n - a));
    for (let j = 0; j < c.length; j++) {
      const t = (a + j) / RATE;
      const off = quiet.some(([x, y]) => t >= x && t < y);
      c[j] = off ? 0 : Math.round(amp * 32767 * Math.sin(2 * Math.PI * 300 * t));
    }
    yield c;
  }
}

test('a pyramid: each level a FACTOR of the one below, peaks and loudness kept, the same bytes back', async () => {
  const p = await pyramidOf(tone(30, 0.5, [[10, 12]]));
  assert.equal(p.bin, BIN / RATE);
  assert.equal(p.levels[0]!.min.length, 3000);
  for (let k = 1; k < p.levels.length; k++) assert.equal(p.levels[k]!.min.length, Math.ceil(p.levels[k - 1]!.min.length / FACTOR));
  assert.ok(p.levels.at(-1)!.min.length <= 512);
  assert.equal(p.duration, 30);
  // a sine at half scale peaks at ±63 and sounds at -9 dB (its root mean square, half scale over √2)
  const top = p.levels.at(-1)!;
  assert.ok(Math.abs(Math.max(...top.max) - 64) <= 1 && Math.abs(Math.min(...top.min) + 64) <= 1);
  const levels = levelsFrom(p, 0, 30, 0.02);
  assert.equal(levels.length, 1500);
  assert.ok(Math.abs(levels[100]! - -9.03) < 0.5, String(levels[100]));
  // the pause is silence, to the window
  assert.equal(levels[550], -120);
  assert.ok(levels[499]! > -10 && levels[600]! > -10);
  const back = readPyramid(pyramidBytes(p))!;
  assert.deepEqual(
    back.levels.map((l) => [...l.min, ...l.max, ...l.loud]),
    p.levels.map((l) => [...l.min, ...l.max, ...l.loud]),
  );
  assert.equal(readPyramid(pyramidBytes(p).subarray(0, 100)), null, 'bytes cut short are none');
  // the Marketplace's peaks: 256 pairs across the whole sound
  const pairs = decodePeaks(summary(p, 256));
  assert.equal(pairs.length, 256);
  assert.ok(pairs.every(([lo, hi]) => lo <= 0 && hi >= 0));
});

test('an hour of sound: the pyramid takes a few MB however long the file, and fit draws from a few thousand bins', async () => {
  const before = process.memoryUsage().arrayBuffers;
  const p = await pyramidOf(tone(3600, 0.3));
  const bytes = pyramidBytes(p).length;
  assert.ok(bytes < 1.5 * 2 ** 20, `${bytes} bytes`);
  assert.ok(process.memoryUsage().arrayBuffers - before < 32 * 2 ** 20);
  // across 1500 points at fit (2.4 s a point), the level drawn has at most FACTOR bins a point
  const shape = { bin: p.bin, factor: p.factor, levels: p.levels.map((l) => l.min.length) };
  const level = levelFor(shape, 3600 / 1500);
  assert.ok(shape.levels[level]! <= 1500 * FACTOR && shape.levels[level]! >= 1500, String(shape.levels[level]));
  // one frame at 32 points a frame (30 fps): the finest
  assert.equal(levelFor(shape, 1 / 30 / 32), 0);
});

test("a clip's gain: its volume, straight between its keys", () => {
  assert.equal(gainAt(undefined, 3), 1);
  assert.equal(gainAt(0.5, 3), 0.5);
  const keys = [
    { at: 1, value: 0 },
    { at: 3, value: 1 },
  ];
  assert.equal(gainAt(keys, 0), 0);
  assert.equal(gainAt(keys, 2), 0.5);
  assert.equal(gainAt(keys, 9), 1);
});

/** Six seconds of a tone with a pause from 2 to 3 s, as a sound file; a picture with no sound beside it. */
function media(dir: string) {
  fs.mkdirSync(path.join(dir, 'media'), { recursive: true });
  // prettier-ignore
  execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'sine=frequency=300:duration=6', '-af', "volume='if(between(t,2,3),0,1)':eval=frame", '-c:a', 'pcm_s16le', path.join(dir, 'media', 'tone.wav')]);
  // prettier-ignore
  execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'color=c=gray:s=64x36:r=30:d=2', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', path.join(dir, 'media', 'silent.mp4')]);
}

test('peaks kept by content in the footage cache: made once, read again, the same file elsewhere reuses them; no sound, none', async () => {
  const dir = tmpProject();
  media(dir);
  const f = path.join(dir, 'media', 'tone.wav');
  assert.equal(keptPyramid(dir, f), null);
  const [a, b] = await Promise.all([ensurePeaks(dir, f, 'later'), ensurePeaks(dir, f, 'asked')]);
  assert.ok(a && a === b, 'one job for both');
  const folder = peaksFolder(dir, f);
  assert.equal(path.dirname(folder), path.join(dir, 'out', 'footage'));
  assert.ok(fs.existsSync(path.join(folder, 'peaks.bin')));
  assert.ok(Math.abs(a.duration - 6) < 0.05, String(a.duration));
  forgetPeaks();
  const again = keptPyramid(dir, f)!;
  assert.equal(again.levels[0]!.min.length, a.levels[0]!.min.length);
  // the same bytes under another name: the same folder
  fs.copyFileSync(f, path.join(dir, 'media', 'copy.wav'));
  assert.equal(peaksFolder(dir, path.join(dir, 'media', 'copy.wav')), folder);
  assert.equal(await ensurePeaks(dir, path.join(dir, 'media', 'silent.mp4')), null);
});

test('waveform: working, then the levels and a tile of peaks; timeline rows say where a clip plays its file', async () => {
  const dir = tmpProject();
  media(dir);
  const p = project();
  fs.mkdirSync(path.join(p.dir, 'media'), { recursive: true });
  fs.copyFileSync(path.join(dir, 'media', 'tone.wav'), path.join(p.dir, 'media', 'talk.mp4.wav'));
  // a file outside the project is refused
  await assert.rejects(p.run('waveform', { src: path.join(dir, 'media', 'tone.wav') }), /not a file of this project/);
  const first = await p.run('waveform', { src: 'media/talk.mp4.wav' });
  assert.ok(first.state === 'working' || first.state === 'ready');
  await ensurePeaks(p.dir, path.join(p.dir, 'media', 'talk.mp4.wav'));
  const shape = await p.run('waveform', { src: 'media/talk.mp4.wav' });
  assert.equal(shape.state, 'ready');
  assert.equal(shape.tile, TILE);
  assert.equal(shape.levels[0], 600);
  const tile = await p.run('waveform', { src: 'media/talk.mp4.wav', level: 0, tile: 0 });
  const peaks = decodePeaks(tile.peaks);
  assert.equal(peaks.length, 600);
  // the pause from 2 to 3 s is flat
  assert.deepEqual(peaks[250], [0, 0]);
  // ffmpeg's sine is an eighth of full scale
  assert.ok(peaks[100]![1] > 0.1 && peaks[100]![1] < 0.2, String(peaks[100]));

  const rows = await p.run('timeline_rows', {});
  const clips = Object.fromEntries(
    rows.rows.flatMap((r: { clips: { element: string }[] }) => r.clips).map((c: { element: string }) => [c.element.split('/').pop(), c]),
  );
  assert.deepEqual(clips.b.wave, { src: 'media/talk.mp4', offset: 3, speed: 1 });
  assert.deepEqual(clips.say.wave, { src: 'media/talk.mp4', offset: 0, speed: 1 });
  assert.equal(clips.talk.muted, true, "a clip's own sound turned off is marked on its clip");
  assert.equal(clips.t1.wave, undefined);
});

test("a track's meter reads its clips' peaks at the playhead, at their volume and the track's (#2234)", () => {
  const wave = (src: string, volume?: number) => ({ src, offset: 0, speed: 1, ...(volume === undefined ? {} : { volume }) });
  const clip = (src: string, start: number, end: number, more: { volume?: number; muted?: boolean } = {}) => ({
    element: src,
    type: 'audio',
    start,
    end,
    ...(more.muted ? { muted: true } : {}),
    wave: wave(src, more.volume),
  });
  const peaks: Record<string, number> = { a: 0.5, b: 0.5, quiet: 0 };
  const asked: [string, number, number][] = [];
  const peak = (w: { src: string }, t: number, span: number) => (asked.push([w.src, t, span]), peaks[w.src] ?? null);
  // one clip, at its own volume and the track's
  assert.equal(trackLevel([clip('a', 1, 3, { volume: 0.5 })], 2, 0.1, 2, peak), 0.5);
  assert.deepEqual(asked.at(-1), ['a', 1, 0.1]);
  // outside every clip, or a muted one: silent, and nothing read
  const n = asked.length;
  assert.equal(trackLevel([clip('a', 1, 3)], 0.5, 0.1, 1, peak), 0);
  assert.equal(trackLevel([clip('a', 1, 3, { muted: true })], 2, 0.1, 1, peak), 0);
  assert.equal(asked.length, n);
  // two clips at once add as uncorrelated sounds: +3 dB, not +6
  assert.ok(Math.abs(trackLevel([clip('a', 0, 3), clip('b', 0, 3)], 2, 0.1, 1, peak)! - Math.SQRT1_2) < 1e-9);
  // a clip's first moment looks back no further than its start
  trackLevel([clip('a', 1, 3)], 1.02, 0.1, 1, peak);
  assert.ok(Math.abs(asked.at(-1)![2] - 0.02) < 1e-9);
  // peaks not read yet: no reading
  assert.equal(trackLevel([clip('unread', 0, 3)], 1, 0.1, 1, peak), null);
  // on the meter: −60 dBFS and quieter empty, full scale full, −6 dBFS nine tenths along, past full scale held full
  assert.equal(meterOf(0), 0);
  assert.equal(meterOf(10 ** (-70 / 20)), 0);
  assert.equal(meterOf(1), 1);
  assert.ok(Math.abs(meterOf(10 ** (-6 / 20)) - 0.9) < 1e-9);
  assert.equal(meterOf(2), 1);
});
