// The sound put beside a picture already encoded (ops/sound-mix.ts muxFilmSound): every frame of the picture stays,
// whichever of the two ffmpeg finishes reading first, and the sound ends with it. ffmpeg's -shortest dropped the last
// one or two frames and still exited 0 when the sound's end came first (#2392); -readrate on the picture makes that
// order happen without a loaded machine. How often it dropped them depends on ffmpeg's version: 6.1 did only with
// a sound shorter than the picture. The mix comes down a pipe as it is made, so a mixer that dies half way looks to
// ffmpeg like the sound's end: the file is refused then too. The mixer here is `cat`, saying what moga-gpu --mix says.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { test, type TestContext } from 'node:test';
import { muxFilmSound } from '../ops/sound-mix.ts';
import { tmpProject } from './helpers.ts';

// the stand-ins for ffmpeg are shell scripts
const posix = { skip: process.platform === 'win32' && 'needs a POSIX shell' };

const run = (cmd: string, args: string[]) => {
  const p = spawnSync(cmd, args, { encoding: 'utf8' });
  assert.equal(p.status, 0, p.stderr);
  return p.stdout;
};

function film(rate: string, frames: number, seconds: number) {
  const dir = tmpProject();
  const video = path.join(dir, 'film.mp4');
  const pcm = path.join(dir, 'mix.f32');
  const picture = ['-f', 'lavfi', '-i', `testsrc2=s=64x36:r=${rate}`, '-frames:v', String(frames), '-c:v', 'libx264', '-pix_fmt', 'yuv420p', video];
  run('ffmpeg', ['-v', 'error', '-y', ...picture]);
  run('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', `sine=frequency=440:sample_rate=48000:duration=${seconds}`, '-ac', '2', '-f', 'f32le', pcm]);
  return { dir, video, pcm, mix: mixer(`cat '${pcm}'`, Math.round(seconds * 48_000)) };
}

/** What moga-gpu --mix does, by a shell script: samples on stdout, then how many frames they were on stderr. */
const mixer = (script: string, frames: number) => ({ cmd: 'sh', args: ['-c', `${script}; echo '{"frames":${frames}}' >&2`] });

/** The picture's packets (time, size and checksum) and how long the sound is, in seconds. */
function read(file: string) {
  const packets = run('ffmpeg', ['-v', 'error', '-i', file, '-map', '0:v', '-c', 'copy', '-f', 'framecrc', '-']);
  const seconds = run('ffprobe', ['-v', 'error', '-select_streams', 'a', '-show_entries', 'stream=duration', '-of', 'csv=p=0', file]);
  return { packets: packets.split('\n').filter((l) => l && !l.startsWith('#')), seconds: Number(seconds) };
}

/** Puts a shell script in ffmpeg's place for the test; `$FFMPEG` in it is the real one. */
function standIn(t: TestContext, dir: string, script: string) {
  const bin = path.join(dir, 'bin');
  const real = run('sh', ['-c', 'command -v ffmpeg']).trim();
  fs.mkdirSync(bin);
  fs.writeFileSync(path.join(bin, 'ffmpeg'), `#!/bin/sh\nFFMPEG='${real}'\n[ "$1" = -version ] && exec "$FFMPEG" "$@"\n${script}\n`, { mode: 0o755 });
  const before = process.env.PATH;
  t.after(() => {
    process.env.PATH = before;
  });
  return () => {
    process.env.PATH = `${bin}${path.delimiter}${before}`;
  };
}

for (const c of [
  { name: 'as long as the picture', rate: '60', fps: 60, frames: 180, sound: 3 },
  { name: 'as long as a picture at a fractional rate', rate: '30000/1001', fps: 30000 / 1001, frames: 61, sound: (61 * 1001) / 30000 },
  { name: 'shorter than the picture', rate: '30', fps: 30, frames: 60, sound: 1 },
])
  test(`every frame stays when the sound is read first: ${c.name}`, posix, async (t) => {
    const { dir, video, mix } = film(c.rate, c.frames, c.sound);
    const whole = fs.readFileSync(video);
    const before = read(video);
    assert.equal(before.packets.length, c.frames);
    const length = c.frames / c.fps;
    // options before the first -i are the picture's: it is read slowly, the sound at once
    standIn(t, dir, 'exec "$FFMPEG" -readrate 15 "$@"')();
    for (let i = 0; i < 8; i++) {
      fs.writeFileSync(video, whole);
      await muxFilmSound(video, mix, 224);
      const after = read(video);
      assert.deepEqual(after.packets, before.packets, `run ${i}`);
      // AAC is written in frames of 1,024 samples
      assert.ok(Math.abs(after.seconds - c.sound) < 1024 / 48_000 + 1e-3, `run ${i}: ${after.seconds} s of sound under ${length} s`);
    }
  });

for (const c of [
  {
    name: 'exits 0 with frames missing',
    script: [
      'for last; do :; done',
      '"$FFMPEG" "$@" && "$FFMPEG" -v error -y -i "$last" -map 0 -c copy -frames:v 58 "$last.cut.mp4" && mv "$last.cut.mp4" "$last"',
    ].join('\n'),
    says: /58 of the film's 60 frames/,
  },
  { name: 'fails', script: 'for last; do :; done\necho half > "$last"\necho broken >&2\nexit 1', says: /ffmpeg: broken/ },
])
  test(`a mux that ${c.name} is refused, and the picture is left as it was`, posix, async (t) => {
    const { dir, video, mix } = film('30', 60, 2);
    const before = fs.readFileSync(video);
    standIn(t, dir, c.script)();
    await assert.rejects(() => muxFilmSound(video, mix, 224), c.says);
    assert.deepEqual(fs.readFileSync(video), before);
    assert.deepEqual(
      fs.readdirSync(dir).filter((f) => f.includes('.sound')),
      [],
    );
  });

test('a mixer that dies half way is refused with what it said, not taken for the end of the sound', posix, async () => {
  const { dir, video, pcm } = film('30', 60, 2);
  const before = fs.readFileSync(video);
  await assert.rejects(() => muxFilmSound(video, mixer(`head -c 384000 '${pcm}'; echo 'tone.wav: gone' >&2; exit 1`, 0), 224), /tone\.wav: gone/);
  assert.deepEqual(fs.readFileSync(video), before);
  assert.deepEqual(fs.readdirSync(dir).sort(), ['film.mp4', 'mix.f32', ...fs.readdirSync(tmpProject())].sort());
});

test('a mix in which nothing sounds leaves the picture as it was, with no sound track', posix, async () => {
  const { video } = film('30', 60, 2);
  const before = fs.readFileSync(video);
  assert.equal(await muxFilmSound(video, mixer('true', 0), 224), undefined);
  assert.deepEqual(fs.readFileSync(video), before);
});

test('stopped, both programs are ended at once and the picture is left as it was', posix, async () => {
  const { video } = film('30', 60, 2);
  const before = fs.readFileSync(video);
  const stop = new AbortController();
  const started = Date.now();
  setTimeout(() => stop.abort(new Error('cancelled')), 300);
  await assert.rejects(() => muxFilmSound(video, { cmd: 'sleep', args: ['60'] }, 224, 'aac', stop.signal), /cancelled/);
  assert.ok(Date.now() - started < 30_000);
  assert.deepEqual(fs.readFileSync(video), before);
});
