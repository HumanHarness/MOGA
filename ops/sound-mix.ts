// A render's sound (FR4): the composition's audio elements (and its video elements' own sound) trimmed, faded, at their volume (or keyframed gain) and
// placed at their times, mixed under the encoded picture. The engine mixes it (moga-gpu --mix, engine/src/mix.rs) from
// each sound's conformed samples (ops/sound-conform.ts), the mixer the web export mixes with in the browser
// (runtime/engine-export.ts mixSound), so the same samples give the same mix on both; ffmpeg only writes it, beside the
// picture in the codec the render asks for (AAC, Opus in a WebM, PCM in a .mov), or by itself as a sound file
// (export_sound). A checkout without the engine built mixes with an ffmpeg graph instead.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { Sound } from '../core/types.ts';
import { ceilingAt, type Loudness, type Mixed, type SoundMaster } from '../core/sound-track.ts';
import { ffmpegBeside, ffmpeg } from './ffmpeg.ts';
import { runBeside } from './run-beside.ts';
import { engineBinary } from './engine-render.ts';
import { CHANNELS, RATE } from './sound-conform.ts';
import { soundSamples } from './denoise-job.ts';
import { srcFile } from './media-ids.ts';
import { audioArgs, LOSSLESS_SOUND, SOUND_DEFAULTS, soundFileArgs, type AudioCodec, type SoundFile } from './encode.ts';

/** A keyframed volume (gain points, seconds from the sound's start) as an ffmpeg expression of t, the time since
 * the trimmed sound begins (off seconds into it): straight lines between the points, flat before and after. */
export function gainExpr(g: [number, number][], off = 0): string {
  const p = g.map(([t, v]) => [+(t - off).toFixed(4), v] as const);
  const terms = [`lt(t,${p[0]![0]})*${p[0]![1]}`, `gte(t,${p.at(-1)![0]})*${p.at(-1)![1]}`];
  for (let k = 1; k < p.length; k++) {
    const [a, va] = p[k - 1]!,
      [b, vb] = p[k]!;
    if (b <= a) continue;
    terms.push(`gte(t,${a})*lt(t,${b})*(${va}+${+(vb - va).toFixed(5)}*(t-${a})/${+(b - a).toFixed(4)})`);
  }
  return terms.join('+');
}

/** Whether a file has a sound stream (a video's own sound may have none), read with ffprobe and kept until it changes. */
const heard = new Map<string, boolean>();
export async function hasSound(f: string): Promise<boolean> {
  const st = fs.statSync(f);
  const key = `${f}|${st.size}|${st.mtimeMs}`;
  let v = heard.get(key);
  if (v === undefined) {
    const r = await ffmpegBeside('ffprobe', ['-v', 'error', '-select_streams', 'a', '-show_entries', 'stream=index', '-of', 'csv=p=0', f]);
    // it never answered (no ffprobe, or it was killed): asked again next time
    if (r.error || r.status === null) return false;
    v = !r.status && r.stdout.toString().trim().length > 0;
    heard.set(key, v);
  }
  return v;
}

/** The composition's sounds, mixed under a rendered stretch [from, from + len) seconds of the video, written with
 * `audio` (AAC, Opus in a WebM, or 24-bit PCM in a .mov) through its master (gain, then its true-peak limiter,
 * docs/decisions/media.md#loudness); answers the mix's loudness, or undefined when nothing sounds in the stretch. */
export async function mixSounds(
  dir: string,
  video: string,
  sounds: Sound[],
  from: number,
  len: number,
  audio: { codec: Exclude<AudioCodec, 'none'>; kbps: number } = { codec: 'aac', kbps: 192 },
  master: SoundMaster = {},
): Promise<Mixed | undefined> {
  // lossy sound at a low rate peaks higher once decoded: its ceiling comes down a dB
  const m = audio.codec === 'pcm' ? master : lowered(master, audio.kbps);
  const args = audioArgs(audio.codec, audio.kbps);
  if (!fs.existsSync(engineBinary())) {
    noEffects(sounds);
    const g = await ffmpegGraph(dir, sounds, from, len, m, 1);
    if (!g) return undefined;
    await mux(video, g.inputs, ['-filter_complex', g.graph, '-map', '0:v', '-map', '[mix]'], args);
    return { loudness: await measureWithFfmpeg(video), limited: 0 };
  }
  const mix = await engineMix(dir, sounds, from, len, m, 'f32');
  if (!mix) return;
  try {
    await mux(video, ['-f', 'f32le', '-ar', String(RATE), '-ac', String(CHANNELS), '-i', mix.file], ['-map', '0:v', '-map', '1:a', ...endAt(len)], args);
    return mix.mixed;
  } finally {
    mix.dispose();
  }
}

/** The master with its ceiling a dB lower where lossy sound at `kbps` would peak over it once decoded. */
const lowered = (master: SoundMaster, kbps: number): SoundMaster =>
  master.truePeak === undefined ? master : { ...master, truePeak: ceilingAt(master.truePeak, kbps) };

/** ffmpeg has no filter that is the engine's effect chain: a sound with effects is mixed by the engine only. */
function noEffects(sounds: Sound[]) {
  const fx = sounds.find((s) => s.effects?.length);
  if (fx) throw new Error(`${fx.id ?? fx.src} has sound effects, which only the engine mixes: run cargo build --release in engine/`);
}

/** The sounds over [from, from + len) mixed by themselves, through their master, into a sound file (export_sound):
 * WAV, FLAC, M4A, MP3 or Opus (ops/encode.ts soundFileArgs). Answers what the mix came to (its loudness, where it was
 * measured), or undefined when nothing sounds in the stretch (and no file is written). */
export async function writeSoundFile(
  dir: string,
  sounds: Sound[],
  from: number,
  len: number,
  master: SoundMaster,
  out: string,
  file: SoundFile,
): Promise<{ mixed?: Mixed } | undefined> {
  const lossy = !LOSSLESS_SOUND.includes(file.format);
  const m = lossy ? lowered(master, file.kbps ?? SOUND_DEFAULTS.kbps[file.format as keyof typeof SOUND_DEFAULTS.kbps]) : master;
  const write = async (input: string[], maps: string[]) => {
    const p = await ffmpegBeside(ffmpeg(), ['-v', 'error', '-y', ...input, ...maps, ...soundFileArgs(file), '-f', MUXER[file.format], out]);
    if (p.status) throw new Error('ffmpeg: ' + p.stderr.trim());
  };
  if (!fs.existsSync(engineBinary())) {
    noEffects(sounds);
    const g = await ffmpegGraph(dir, sounds, from, len, m, 0);
    if (!g) return undefined;
    await write(g.inputs, ['-filter_complex', g.graph, '-map', '[mix]']);
    return { mixed: { loudness: await measureWithFfmpeg(out), limited: 0 } };
  }
  const mix = await engineMix(dir, sounds, from, len, m, 'wav');
  if (!mix) return;
  try {
    await write(['-i', mix.file], ['-map', '0:a']);
    return { mixed: mix.mixed };
  } finally {
    mix.dispose();
  }
}

/** The muxer each sound file is written with, whatever its name ends in (a hidden partial file's name says nothing). */
const MUXER: Record<SoundFile['format'], string> = { wav: 'wav', flac: 'flac', m4a: 'ipod', mp3: 'mp3', opus: 'ogg' };

/** A film's sound mixed by the engine as an export hands it to its encoder (`moga-gpu --sound`): a 32-bit float WAVE
 * of the stretch [from, from + len) seconds, through its master, with the ceiling lowered for `kbps` as mixSounds
 * lowers it. Undefined when nothing sounds in the stretch; `dispose` removes the file. */
export async function mixFilm(dir: string, sounds: Sound[], from: number, len: number, kbps = 192, master: SoundMaster = {}) {
  return engineMix(dir, sounds, from, len, lowered(master, kbps), 'wav');
}

/** The engine's mix (moga-gpu --mix) of the sounds that play in [from, from + len), written as raw samples or a WAVE. */
async function engineMix(
  dir: string,
  sounds: Sound[],
  from: number,
  len: number,
  master: SoundMaster,
  as: 'f32' | 'wav',
): Promise<{ file: string; mixed?: Mixed; dispose: () => void } | undefined> {
  const placed: Sound[] = [];
  for (const s of sounds) {
    const f = srcFile(dir, s.src);
    if (!fs.existsSync(f)) throw new Error(`sound ${s.src} not found`);
    const at = s.at ?? 0;
    // one that plays only outside the stretch is not decoded for it
    if (at >= from + len || at + (s.dur ?? Infinity) <= from) continue;
    placed.push({ ...s, src: (await soundSamples(dir, f, s.effects)).file });
  }
  if (!placed.length) return;
  const work = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-mix-'));
  const dispose = () => fs.rmSync(work, { recursive: true, force: true });
  try {
    const spec = path.join(work, 'mix.json');
    const file = path.join(work, `mix.${as}`);
    fs.writeFileSync(spec, JSON.stringify({ sounds: placed, from, len, master }));
    const r = await runBeside(engineBinary(), ['--mix', spec, file]);
    if (r.status) throw new Error(`moga-gpu --mix: ${(r.stderr || r.error?.message || '').trim()}`);
    const said = JSON.parse(r.stdout.toString()) as { frames: number } & Partial<Mixed>;
    if (!said.frames) {
      dispose();
      return;
    }
    return { file, dispose, ...(said.loudness && { mixed: { loudness: said.loudness, limited: said.limited ?? 0 } }) };
  } catch (e) {
    dispose();
    throw e;
  }
}

/** A film's mix (mixFilm's WAVE) encoded as AAC at `kbps` beside the picture an encoder wrote without it, in place and
 * cut at the film's end (`len` seconds): for a bitrate the encoder's own AAC does not take (Media Foundation's stops at
 * 192 kbps). */
export async function muxFilmSound(video: string, wav: string, kbps: number, len: number, codec: 'aac' | 'pcm' = 'aac'): Promise<void> {
  await mux(video, ['-i', wav], ['-map', '0:v', '-map', '1:a', ...endAt(len)], audioArgs(codec, kbps));
}

/** Ends the sound at `len` seconds, to the sample. */
const endAt = (len: number) => ['-af', `atrim=end_sample=${Math.round(len * RATE)}`];

/** How many packets of picture a file holds, counted from the packets themselves. */
async function picturePackets(file: string): Promise<number> {
  const r = await ffmpegBeside('ffprobe', [
    '-v',
    'error',
    '-count_packets',
    '-select_streams',
    'v:0',
    '-show_entries',
    'stream=nb_read_packets',
    '-of',
    'csv=p=0',
    file,
  ]);
  const n = Number.parseInt(r.stdout.toString(), 10);
  if (r.status || !(n > 0)) throw new Error(`ffprobe could not count the frames of ${path.basename(file)}: ${(r.stderr || r.error?.message || '').trim()}`);
  return n;
}

/** The video with the sound `input` gives (mapped by `maps`, which ends it with the picture) encoded beside its picture
 * with `args`, in place. Never with -shortest: when the sound's end reaches ffmpeg's muxer before the last pictures, it
 * drops them and still exits 0 (#2392). The picture is counted, so a file missing any is refused, not delivered. */
async function mux(video: string, input: string[], maps: string[], args: string[]): Promise<void> {
  const ext = path.extname(video) || '.mp4';
  const tmp = video.slice(0, video.length - path.extname(video).length) + '.sound' + ext;
  try {
    const p = await ffmpegBeside(ffmpeg(), ['-v', 'error', '-y', '-i', video, ...input, ...maps, '-c:v', 'copy', ...args, tmp]);
    if (p.status !== 0) throw new Error('ffmpeg: ' + (p.stderr.trim() || p.error?.message || `stopped by ${p.signal}`));
    const [want, got] = [await picturePackets(video), await picturePackets(tmp)];
    if (got !== want) throw new Error(`ffmpeg wrote ${got} of the film's ${want} frames beside its sound`);
    fs.renameSync(tmp, video);
  } finally {
    fs.rmSync(tmp, { force: true });
  }
}

/** The same mix as an ffmpeg graph, where the engine is not built: its inputs (numbered from `first`, after any
 * input before them) and the graph that ends in [mix]; undefined when nothing sounds in the stretch. Its gain steps
 * once per decoded frame (1,024 samples), not at every sample as the engine's does; its master's limiter is ffmpeg's
 * alimiter, which holds the sample peak rather than the true peak, so its loudness is ffmpeg's ebur128 filter's
 * reading of the sound written. */
async function ffmpegGraph(dir: string, sounds: Sound[], from: number, len: number, master: SoundMaster, first: number) {
  const inputs: string[] = [];
  const chains: string[] = [];
  for (const [i, s] of sounds.entries()) {
    const f = srcFile(dir, s.src);
    if (!fs.existsSync(f)) throw new Error(`sound ${s.src} not found`);
    const at = (s.at ?? 0) - from;
    const skip = (s.in ?? 0) + Math.max(0, -at);
    const dur = Math.max(0, (s.dur ?? Infinity) - Math.max(0, -at));
    if (!(dur > 0) || at >= len) continue;
    // a video with no sound of its own adds nothing
    if (s.video && !(await hasSound(f))) continue;
    inputs.push('-i', f);
    const k = inputs.length / 2 - 1;
    const f2: string[] = [`atrim=start=${skip.toFixed(3)}${Number.isFinite(dur) ? ':duration=' + dur.toFixed(3) : ''}`, 'asetpts=PTS-STARTPTS'];
    if (s.fadeIn) f2.push(`afade=t=in:d=${s.fadeIn}`);
    if (s.fadeOut && Number.isFinite(dur)) f2.push(`afade=t=out:st=${Math.max(0, dur - s.fadeOut).toFixed(3)}:d=${s.fadeOut}`);
    f2.push(
      s.gain ? `volume='${gainExpr(s.gain, Math.max(0, -at))}':eval=frame` : `volume=${s.volume ?? 1}`,
      `adelay=${Math.round(Math.max(0, at) * 1000)}:all=1`,
    );
    chains.push(`[${k + first}:a]${f2.join(',')}[a${i}]`);
  }
  if (!chains.length) return undefined;
  const labels = chains.map((c) => c.slice(c.lastIndexOf('[')));
  // amix stamps its first frame with a broken time when a delayed input starts it (ffmpeg 6.1), and the muxer then
  // cuts the sound to a fraction of a second: its frames are stamped again from their count
  const graph = [
    ...chains,
    `${labels.join('')}amix=inputs=${labels.length}:normalize=0:dropout_transition=0,asetpts=N/SR/TB,apad,atrim=duration=${len.toFixed(3)}${masterChain(master)}[mix]`,
  ].join(';');
  return { inputs, graph };
}

/** A master as ffmpeg filters after the mix: its gain, then alimiter at its ceiling (3 ms look-ahead, 100 ms release,
 * as the engine's limiter). */
function masterChain(m: SoundMaster): string {
  const out: string[] = [];
  if (m.gain) out.push(`volume=${m.gain.toFixed(3)}dB`);
  if (m.truePeak !== undefined) out.push(`alimiter=limit=${Math.pow(10, m.truePeak / 20).toFixed(5)}:attack=3:release=100:level=disabled`);
  return out.map((f) => ',' + f).join('');
}

/** A file's sound as ffmpeg's ebur128 filter measures it (BS.1770, its true peak 4× oversampled). */
export async function measureWithFfmpeg(file: string): Promise<Loudness> {
  const r = await ffmpegBeside(ffmpeg(), ['-hide_banner', '-nostats', '-i', file, '-map', '0:a:0', '-af', 'ebur128=peak=true', '-f', 'null', '-']);
  if (r.status) throw new Error('ffmpeg: ' + r.stderr.trim());
  const summary = r.stderr.slice(r.stderr.lastIndexOf('Summary:'));
  const read = (label: string) => {
    const m = new RegExp(`${label}:\\s+(-?[\\d.]+|-inf)`).exec(summary);
    return m && m[1] !== '-inf' ? Number(m[1]) : null;
  };
  const integrated = read('I');
  // ebur128 says −70 when every block is gated out
  const silent = integrated === null || integrated <= -70;
  return { integrated: silent ? null : integrated, range: read('LRA') ?? 0, truePeak: read('Peak'), maxMomentary: null, maxShortTerm: null, silent };
}
