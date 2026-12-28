// The export dialog's sound settings and the operations behind them, walked at random from a seed (replay one with
// EXPORT_SOUND_MONKEY_SEEDS=7 EXPORT_SOUND_MONKEY_STEPS=400 node --test test/export-sound-monkey.test.ts):
//
// - The dialog (studio/features/export-choice.ts): random clicks on what it offers, on the desktop and the web
//   version. After each one the film's sound is one its file carries, its bitrate one of the steps shown (so a
//   segment is always selected), and what the dialog asks render and export_sound for is never refused.
// - export_sound: random formats, bitrates, depths, rates, parts (element, from/to past the end, backwards) and
//   out names, valid or not. Each either is refused with the reason it should be, or writes one sound stream in the
//   format and rate asked for, as long as the stretch range() resolves, and leaves no partial file behind.
// - The mix a film's picture is given (mixFilm, encodeFilmSound, joinFilm) is as long as the picture, whatever the stretch, the frame
//   rate and the bitrate, and the picture keeps every frame.
// The engine walks need moga-gpu built (cd engine && cargo build --release --bin moga-gpu).
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { AUDIO_CODECS, AUDIO_CODECS_OF, SOUND_FORMATS, type AudioCodec, type SoundFormat } from '../core/sound-formats.ts';
import { createContext } from '../ops/context.ts';
import { audioCodecRefusal, rateArg, soundFileRefusal } from '../ops/encode.ts';
import { engineBinary } from '../ops/engine-render.ts';
import { ffmpeg } from '../ops/ffmpeg.ts';
import { concatList } from '../ops/export-run.ts';
import { registry } from '../ops/registry.ts';
import { encodeFilmSound, joinFilm, mixFilm } from '../ops/sound-mix.ts';
import {
  AUDIO_KBPS,
  encodeSound,
  SOUND_KBPS,
  SOUND_START,
  soundForCodec,
  soundFormatPicked,
  soundFormats,
  soundPicked,
  soundRateFixed,
  soundRequest,
  type SoundChoice,
  type VideoCodec,
} from '../studio/features/export-choice.ts';
import { tmpProject } from './helpers.ts';
import { random } from './monkey/random.ts';

const STEPS = Number(process.env.EXPORT_SOUND_MONKEY_STEPS ?? 0);
const SEEDS = (process.env.EXPORT_SOUND_MONKEY_SEEDS ?? '1,2,3').split(',').map(Number);
type Rand = () => number;
const pick = <T>(r: Rand, xs: readonly T[]): T => xs[Math.floor(r() * xs.length)]!;

for (const web of [false, true])
  for (const seed of SEEDS)
    test(`export dialog monkey ${seed}${web ? ' (web)' : ''}: every pick leaves a sound the file carries, a bitrate shown, and a request taken`, () => {
      const r = random(seed);
      const codecs: VideoCodec[] = web ? ['h264', 'vp9'] : ['h264', 'h265', 'vp9', 'prores'];
      let codec: VideoCodec = 'h264';
      let film = { sound: 'aac' as AudioCodec, audio: 192 };
      let file: SoundChoice = { ...SOUND_START };
      const trail: string[] = [];
      for (let i = 0; i < (STEPS || 400); i++) {
        const step = pick(r, ['codec', 'quality', 'sound', 'kbps', 'format', 'depth', 'fileKbps', 'rate'] as const);
        if (step === 'codec') {
          codec = pick(r, codecs);
          film = soundForCodec(codec, film.sound, film.audio);
        } else if (step === 'quality') film = soundPicked(AUDIO_CODECS_OF[codec][0]!, pick(r, [192, 128]));
        else if (step === 'sound') film = soundPicked(pick(r, AUDIO_CODECS_OF[codec]), film.audio);
        else if (step === 'kbps' && AUDIO_KBPS[film.sound]) film = { ...film, audio: pick(r, AUDIO_KBPS[film.sound]!) };
        else if (step === 'format') file = soundFormatPicked(file, pick(r, soundFormats(web)));
        else if (step === 'depth') file = { ...file, depth: pick(r, [16, 24] as const) };
        else if (step === 'fileKbps' && SOUND_KBPS[file.format]) file = { ...file, kbps: pick(r, SOUND_KBPS[file.format]!) };
        else if (step === 'rate' && !soundRateFixed(file, web)) file = { ...file, rate: pick(r, [44_100, 48_000] as const) };
        trail.push(`${step} → ${codec}/${film.sound}@${film.audio} ${file.format}/${file.kbps}/${file.depth}/${file.rate}`);
        const at = `seed ${seed}, step ${i}:\n${trail.slice(-6).join('\n')}`;
        assert.ok(AUDIO_CODECS_OF[codec].includes(film.sound), at);
        if (AUDIO_KBPS[film.sound]) assert.ok(AUDIO_KBPS[film.sound]!.includes(film.audio), `no bitrate selected: ${at}`);
        const enc = encodeSound(film.sound, film.audio);
        assert.equal(audioCodecRefusal(enc.audioCodec, codec), undefined, at);
        assert.equal('audio' in enc, film.sound === 'aac' || film.sound === 'opus', at);
        assert.ok(soundFormats(web).includes(file.format), at);
        if (SOUND_KBPS[file.format]) assert.ok(SOUND_KBPS[file.format]!.includes(file.kbps), `no bitrate selected: ${at}`);
        const asked = soundRequest(file, web);
        assert.equal(soundFileRefusal(asked), undefined, at);
        if (web) assert.equal(asked.rate, undefined, `the web version writes 48 kHz only: ${at}`);
      }
    });

const engine = { skip: !fs.existsSync(engineBinary()) && 'moga-gpu is not built' };
const FPS = 30;
const FRAMES = 120;
const TONE = [0.5, 2.5];
const film = `export default (
  <Composition id="film" width={160} height={90} fps={${FPS}} duration={${FRAMES / FPS}}>
    <Rect id="ground" w={160} h={90} x={80} y={45} fill="#202020" />
    <Audio id="tone" src="tone.wav" start={${TONE[0]}} volume={0.5} />
  </Composition>
);
`;
function project() {
  const dir = tmpProject();
  fs.mkdirSync(path.join(dir, 'compositions'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'compositions', 'film.tsx'), film);
  spawnSync(ffmpeg(), ['-y', '-v', 'error', '-f', 'lavfi', '-i', 'sine=frequency=440:sample_rate=48000:duration=2', '-ac', '2', path.join(dir, 'tone.wav')]);
  return { dir, ctx: createContext(dir) };
}
type Probe = {
  streams: { codec_type: string; codec_name: string; sample_rate?: string; nb_frames?: string; duration?: string; bit_rate?: string }[];
  format: { duration: string; bit_rate?: string };
};
const probe = (file: string) =>
  JSON.parse(
    spawnSync(
      'ffprobe',
      ['-v', 'error', '-show_entries', 'stream=codec_type,codec_name,sample_rate,nb_frames,duration,bit_rate:format=duration,bit_rate', '-of', 'json', file],
      {
        encoding: 'utf8',
      },
    ).stdout,
  ) as Probe;
const CODEC: Record<SoundFormat, string[]> = { wav: ['pcm_s16le', 'pcm_s24le'], flac: ['flac'], m4a: ['aac'], mp3: ['mp3'], opus: ['opus'] };
const LOSSY_PAD = 0.1;

/** The frames range() resolves for the input (ops/registry/inputs.ts), for the oracle. */
function stretch(i: { element?: string; from?: number; to?: number }) {
  let a = 0,
    b = FRAMES;
  // an Audio element without a duration lasts to the composition's end, past its file's
  if (i.element === 'tone') a = Math.round(TONE[0]! * FPS);
  if (i.from !== undefined) a = Math.round(i.from * FPS);
  if (i.to !== undefined) b = Math.round(i.to * FPS);
  a = Math.max(0, Math.min(a, FRAMES));
  b = Math.max(a + 1, Math.min(b, FRAMES));
  return [a, b] as const;
}

for (const seed of SEEDS)
  test(`export_sound monkey ${seed}: each random request is refused for its reason or writes the sound asked for`, engine, async () => {
    const r = random(seed * 7919);
    const { dir, ctx } = project();
    for (let i = 0; i < (STEPS || 14); i++) {
      const format = pick(r, SOUND_FORMATS);
      const input = {
        composition: 'film',
        format,
        ...(r() < 0.5 && { kbps: pick(r, [32, 64, 100, 128, 192, 224, 320, 512]) }),
        ...(r() < 0.4 && { depth: pick(r, [16, 24] as const) }),
        ...(r() < 0.4 && { rate: pick(r, [44_100, 48_000] as const) }),
        ...(r() < 0.3 && { element: pick(r, ['tone', 'ground', 'nope']) }),
        ...(r() < 0.4 && { from: pick(r, [0, 0.2, 1, 1.5, 2.7, 4, 7]) }),
        ...(r() < 0.4 && { to: pick(r, [0.2, 0.4, 1, 1.5, 3, 9]) }),
        ...(r() < 0.4 && { out: `out/m${i}.${pick(r, [format, format, format.toUpperCase(), 'wav', 'aac'])}` }),
      };
      const at = `seed ${seed}, request ${i}: ${JSON.stringify(input)}`;
      const [a, b] = stretch(input);
      // the oracle's own reading of the rules, not soundFileRefusal's
      const lossless = format === 'wav' || format === 'flac';
      const why =
        (lossless && input.kbps !== undefined ? 'lossless' : undefined) ??
        (!lossless && input.depth !== undefined ? 'lossy' : undefined) ??
        (format === 'mp3' && input.kbps !== undefined && ![32, 64, 128, 192, 224, 320].includes(input.kbps) ? `not ${input.kbps}` : undefined) ??
        (format === 'opus' && input.rate === 44_100 ? '48 kHz' : undefined) ??
        (input.out && path.extname(input.out).toLowerCase() !== '.' + format ? 'name out' : undefined) ??
        (input.element === 'nope' ? 'not found' : undefined) ??
        (a / FPS < TONE[1]! && b / FPS > TONE[0]! ? undefined : 'nothing sounds');
      const run = registry.run('export_sound', input, ctx) as Promise<{
        out: string;
        seconds: number;
        rate: number;
        from: number;
        to: number;
        kbps?: number;
        depth?: number;
      }>;
      if (why) {
        await assert.rejects(run, (e: Error) => e.message.includes(why), at);
        continue;
      }
      const w = await run;
      const want = (b - a) / FPS;
      assert.equal(w.seconds, +want.toFixed(3), at);
      assert.deepEqual([w.from, w.to], [+(a / FPS).toFixed(3), +(b / FPS).toFixed(3)], at);
      const rate = format === 'opus' ? 48_000 : (input.rate ?? 48_000);
      assert.equal(w.rate, rate, at);
      const p = probe(path.join(dir, w.out));
      assert.equal(p.streams.length, 1, `one sound stream: ${at}`);
      assert.ok(CODEC[format].includes(p.streams[0]!.codec_name), `${p.streams[0]!.codec_name}: ${at}`);
      if (format === 'wav') assert.equal(p.streams[0]!.codec_name, `pcm_s${input.depth ?? 24}le`, at);
      assert.equal(Number(p.streams[0]!.sample_rate), rate, at);
      const off = Number(p.format.duration) - want;
      assert.ok(lossless ? Math.abs(off) < 0.001 : off > -0.001 && off < LOSSY_PAD, `${p.format.duration} s for ${want} s: ${at}`);
      // a constant-bitrate MP3 is as asked. AAC and Opus are variable: the bitrate is their average over music, and
      // libopus spends up to 60% more on a pure tone (a tone at 32 kbps for 10 s: 52 kbps), never twice it. Checked
      // over a second: a shorter file's bitrate is mostly its headers.
      const kbps = Number(p.streams[0]!.bit_rate ?? p.format.bit_rate) / 1000;
      if (want < 1) void 0;
      else if (format === 'mp3') assert.ok(Math.abs(kbps - (input.kbps ?? 192)) < 0.05 * (input.kbps ?? 192) + 2, `${kbps} kbps: ${at}`);
      else if (!lossless) assert.ok(kbps < 1.8 * (w.kbps ?? 0) + 8, `${kbps} kbps for ${w.kbps}: ${at}`);
      assert.deepEqual(
        fs.readdirSync(path.join(dir, 'out')).filter((f) => f.includes('partial')),
        [],
        at,
      );
    }
  });

for (const seed of SEEDS)
  test(`film mix monkey ${seed}: the sound put beside the picture ends with it, and the picture is whole`, engine, async () => {
    const r = random(seed * 104_729);
    const { dir } = project();
    const sounds = [{ src: '/tone.wav', at: TONE[0]!, dur: 2 }];
    for (let i = 0; i < (STEPS || 4); i++) {
      const fps = pick(r, [24, 25, 30_000 / 1001, 30, 60]);
      const from = Math.floor(r() * 2 * fps);
      const frames = 1 + Math.floor(r() * 3 * fps);
      const kbps = pick(r, [64, 100, 224, 256, 320, 512]);
      const at = `seed ${seed}, film ${i}: frames ${from}+${frames} at ${fps} fps, ${kbps} kbps`;
      const mix = await mixFilm(dir, sounds, from / fps, frames / fps, kbps);
      if (!mix) {
        assert.ok(from / fps >= TONE[1]! || (from + frames) / fps <= TONE[0]!, `silent mix: ${at}`);
        continue;
      }
      try {
        const video = path.join(dir, `v${i}.mp4`);
        spawnSync(ffmpeg(), [
          '-y',
          '-v',
          'error',
          '-f',
          'lavfi',
          '-i',
          `color=c=gray:s=64x36:r=${rateArg(fps)}`,
          '-frames:v',
          String(frames),
          '-c:v',
          'libx264',
          video,
        ]);
        const sound = path.join(dir, `s${i}.m4a`);
        const list = path.join(dir, `v${i}.txt`);
        const out = path.join(dir, `film${i}.mp4`);
        await encodeFilmSound(mix, sound, kbps);
        fs.writeFileSync(list, concatList([{ from: 0, to: frames, file: video }], fps));
        await joinFilm(list, sound, out, frames);
        const p = probe(out);
        const v = p.streams.find((s) => s.codec_type === 'video')!;
        const s = p.streams.find((s) => s.codec_type === 'audio')!;
        assert.equal(Number(v.nb_frames), frames, `the picture is whole: ${at}`);
        assert.equal(s.codec_name, 'aac', at);
        // AAC is written in frames of 1,024 samples: one may run past the picture's end
        assert.ok(Math.abs(Number(s.duration) - frames / fps) < 1024 / 48_000 + 1e-3, `sound ${s.duration} s under ${frames / fps} s: ${at}`);
      } finally {
        mix.dispose();
      }
    }
  });

test('the monkey covers every sound codec and sound format', () => {
  assert.deepEqual(new Set(Object.values(AUDIO_CODECS_OF).flat()), new Set(AUDIO_CODECS));
  assert.deepEqual(new Set([...soundFormats(false), ...soundFormats(true)]), new Set(SOUND_FORMATS));
});
