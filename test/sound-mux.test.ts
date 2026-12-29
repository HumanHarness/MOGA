// An export's sound encoded by itself (ops/sound-mix.ts encodeFilmSound) and put beside the parts of its picture
// (joinFilm): every frame of the picture stays, whichever of the two ffmpeg finishes reading first, and the sound ends
// with it. ffmpeg's -shortest dropped the last one or two frames and still exited 0 when the sound's end came first
// (#2392); -readrate on the picture makes that order happen without a loaded machine. How often it dropped them depends
// on ffmpeg's version: 6.1 did only with a sound shorter than the picture. The mix comes down a pipe as it is made, so a
// mixer that dies half way looks to ffmpeg like the sound's end: the sound is refused then too. The mixer here is `cat`,
// saying what moga-gpu --mix says.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { test, type TestContext } from 'node:test';
import { concatList } from '../ops/export-run.ts';
import { encodeFilmSound, joinFilm } from '../ops/sound-mix.ts';
import { tmpProject } from './helpers.ts';

// the stand-ins for ffmpeg are shell scripts
const posix = { skip: process.platform === 'win32' && 'needs a POSIX shell' };

const run = (cmd: string, args: string[]) => {
  const p = spawnSync(cmd, args, { encoding: 'utf8' });
  assert.equal(p.status, 0, p.stderr);
  return p.stdout;
};

/** A picture of `frames` frames in two parts, as an export writes it, and a mix of `seconds`. */
function film(rate: string, frames: number, seconds: number) {
  const dir = tmpProject();
  const pcm = path.join(dir, 'mix.f32');
  const half = Math.floor(frames / 2);
  const parts = [
    [0, half],
    [half, frames],
  ].map(([from, to]) => {
    // a quote in the name is one ffmpeg's list has to escape
    const file = path.join(dir, `it's ${from}.mp4`);
    const picture = [
      '-f',
      'lavfi',
      '-i',
      `testsrc2=s=64x36:r=${rate}`,
      '-vf',
      `trim=start_frame=${from},setpts=PTS-STARTPTS`,
      '-frames:v',
      String(to! - from!),
    ];
    run('ffmpeg', ['-v', 'error', '-y', ...picture, '-c:v', 'libx264', '-pix_fmt', 'yuv420p', file]);
    return { from: from!, to: to!, file, bytes: 0, made: '', light: null };
  });
  run('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', `sine=frequency=440:sample_rate=48000:duration=${seconds}`, '-ac', '2', '-f', 'f32le', pcm]);
  const list = path.join(dir, 'film.txt');
  return {
    dir,
    parts,
    list,
    pcm,
    sound: path.join(dir, 'sound.m4a'),
    out: path.join(dir, 'film.mp4'),
    mix: mixer(`cat '${pcm}'`, Math.round(seconds * 48_000)),
  };
}

/** What moga-gpu --mix does, by a shell script: samples on stdout, then how many frames they were on stderr. */
const mixer = (script: string, frames: number) => ({ cmd: 'sh', args: ['-c', `${script}; echo '{"frames":${frames}}' >&2`] });

/** The pictures as decoded, when each is shown, and how long the sound is, in seconds. */
function read(file: string) {
  const crc = run('ffmpeg', ['-v', 'error', '-i', file, '-map', '0:v', '-fps_mode', 'passthrough', '-f', 'framecrc', '-']);
  const rows = crc.split('\n').filter((l) => l && !l.startsWith('#'));
  const shown = run('ffprobe', ['-v', 'error', '-select_streams', 'v', '-show_entries', 'packet=pts_time', '-of', 'csv=p=0', file]);
  const seconds = run('ffprobe', ['-v', 'error', '-select_streams', 'a', '-show_entries', 'stream=duration', '-of', 'csv=p=0', file]);
  return {
    pictures: rows.map((l) => l.split(',').at(-1)!.trim()),
    shown: shown
      .trim()
      .split(/\s+/)
      .map(parseFloat)
      .sort((a, b) => a - b),
    seconds: Number(seconds),
  };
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
  {
    name: 'as long as the picture',
    rate: '60',
    fps: 60,
    frames: 180,
    sound: 3,
  },
  {
    name: 'as long as a picture at a fractional rate',
    rate: '30000/1001',
    fps: 29.97,
    frames: 61,
    sound: (61 * 1001) / 30000,
  },
  {
    name: 'shorter than the picture',
    rate: '30',
    fps: 30,
    frames: 60,
    sound: 1,
  },
])
  test(`every frame stays, in its place, when the sound is read first: ${c.name}`, posix, async (t) => {
    const { dir, parts, list, sound, out, mix } = film(c.rate, c.frames, c.sound);
    assert.ok(await encodeFilmSound(mix, sound, 224));
    fs.writeFileSync(list, concatList(parts, c.fps));
    const pictures = parts.flatMap((p) => read(p.file).pictures);
    assert.equal(pictures.length, c.frames);
    // options before the first -i are the picture's: it is read slowly, the sound at once
    standIn(t, dir, 'exec "$FFMPEG" -readrate 15 "$@"')();
    for (let i = 0; i < 8; i++) {
      await joinFilm(list, sound, out, c.frames);
      const film = read(out);
      assert.deepEqual(film.pictures, pictures, `run ${i}`);
      film.shown.forEach((at, k) => assert.ok(Math.abs(at - k / c.fps) < 1e-3, `run ${i}: frame ${k} is shown at ${at} s`));
      // AAC is written in frames of 1,024 samples
      assert.ok(Math.abs(film.seconds - c.sound) < 1024 / 48_000 + 1e-3, `run ${i}: ${film.seconds} s of sound, not ${c.sound}`);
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
  test(`a join that ${c.name} is refused`, posix, async (t) => {
    const { dir, parts, list, out } = film('30', 60, 2);
    fs.writeFileSync(list, concatList(parts, 30));
    standIn(t, dir, c.script)();
    await assert.rejects(() => joinFilm(list, undefined, out, 60), c.says);
  });

test('a mixer that dies half way is refused with what it said, not taken for the end of the sound', posix, async () => {
  const { pcm, sound } = film('30', 60, 2);
  await assert.rejects(() => encodeFilmSound(mixer(`head -c 384000 '${pcm}'; echo 'tone.wav: gone' >&2; exit 1`, 0), sound, 224), /tone\.wav: gone/);
});

test('a mix in which nothing sounds is no file', posix, async () => {
  const { sound } = film('30', 60, 2);
  assert.equal(await encodeFilmSound(mixer('true', 0), sound, 224), undefined);
  assert.ok(!fs.existsSync(sound));
});

test('stopped, both programs are ended at once', posix, async () => {
  const { sound } = film('30', 60, 2);
  const stop = new AbortController();
  const started = Date.now();
  setTimeout(() => stop.abort(new Error('cancelled')), 300);
  await assert.rejects(() => encodeFilmSound({ cmd: 'sleep', args: ['60'] }, sound, 224, 'aac', stop.signal), /cancelled/);
  assert.ok(Date.now() - started < 30_000);
});
