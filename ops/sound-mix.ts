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
import { ffmpegBeside, ffmpeg, ffmpegPiped } from './ffmpeg.ts';
import type { Program } from './run-beside.ts';
import { engineBinary, engineMemoryArgs } from './engine-render.ts';
import { RATE } from './sound-conform.ts';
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
  const output = [...soundFileArgs(file), ...MUXER[file.format], out];
  if (!fs.existsSync(engineBinary())) {
    noEffects(sounds);
    const g = await ffmpegGraph(dir, sounds, from, len, m, 0);
    if (!g) return undefined;
    const p = await ffmpegBeside(ffmpeg(), ['-v', 'error', '-y', ...g.inputs, '-filter_complex', g.graph, '-map', '[mix]', ...output]);
    if (p.status) throw new Error('ffmpeg: ' + p.stderr.trim());
    return { mixed: { loudness: await measureWithFfmpeg(out), limited: 0 } };
  }
  const mix = await engineMix(dir, sounds, from, len, m);
  if (!mix) return;
  try {
    const written = await writeMix(mix, [], ['-map', '0:a', ...output]);
    if (!written) fs.rmSync(out, { force: true });
    return written;
  } finally {
    mix.dispose();
  }
}

/** The muxer each sound file is written with, whatever its name ends in (a hidden partial file's name says nothing). A
 * WAV past the 4 GB its header can say (4 h 8 min at 24 bits) is written as RF64, its 64-bit form. */
const MUXER: Record<SoundFile['format'], string[]> = {
  wav: ['-f', 'wav', '-rf64', 'auto'],
  flac: ['-f', 'flac'],
  m4a: ['-f', 'ipod'],
  mp3: ['-f', 'mp3'],
  opus: ['-f', 'ogg'],
};

/** A mix ready to be written: the program that writes its samples (RATE, stereo, 32-bit floats) to its stdout as it
 * mixes them, so a mix of any length takes no memory and no disk of its own, and says last on its stderr what the mix
 * came to; `dispose` removes what it was told to mix. */
export type Mix = Program & { dispose: () => void };

/** A film's sound over [from, from + len) seconds, ready to be encoded (encodeFilmSound), through its master
 * with the ceiling lowered for `kbps` as writeSoundFile lowers it. Its samples are decoded by now, so what is missing is
 * said before the film is drawn. Undefined when nothing sounds in the stretch. */
export const mixFilm = (dir: string, sounds: Sound[], from: number, len: number, kbps = 192, master: SoundMaster = {}): Promise<Mix | undefined> =>
  engineMix(dir, sounds, from, len, lowered(master, kbps));

/** The engine's mix (moga-gpu --mix) of the sounds that play in [from, from + len). */
async function engineMix(dir: string, sounds: Sound[], from: number, len: number, master: SoundMaster): Promise<Mix | undefined> {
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
  const spec = path.join(work, 'mix.json');
  fs.writeFileSync(spec, JSON.stringify({ sounds: placed, from, len, master }));
  return {
    cmd: engineBinary(),
    args: ['--mix', spec, '-', ...engineMemoryArgs()],
    dispose: () => fs.rmSync(work, { recursive: true, force: true }),
  };
}

/** Runs ffmpeg with the mix as its input after those of `before`, as it is mixed. Answers what the mix came to, or
 * undefined when nothing sounded, and then what ffmpeg wrote is no sound. */
async function writeMix(mix: Program, before: string[], after: string[], signal?: AbortSignal): Promise<{ mixed?: Mixed } | undefined> {
  const input = ['-f', 'f32le', '-ar', String(RATE), '-ac', '2', '-i', 'pipe:0'];
  const r = await ffmpegPiped(mix, ['-v', 'error', '-y', ...before, ...input, ...after], signal);
  signal?.throwIfAborted();
  const last = r.from.stderr.trim().split('\n').at(-1) ?? '';
  const said = r.from.status === 0 ? (JSON.parse(last) as { frames: number } & Partial<Mixed>) : undefined;
  if (said?.frames === 0) return;
  if (r.failed)
    throw new Error(
      `${r.failed === r.from ? 'moga-gpu --mix' : 'ffmpeg'}: ${r.failed.stderr.trim() || r.failed.error?.message || `stopped by ${r.failed.signal}`}`,
    );
  return { ...(said?.loudness && { mixed: { loudness: said.loudness, limited: said.limited ?? 0 } }) };
}

/** How many pictures a file holds: from its index where it has one (an MP4 or .mov lists every sample it holds), else (a
 * WebM) counted from the packets themselves, which reads the whole file. */
async function pictures(file: string): Promise<number> {
  const ask = async (entry: 'nb_frames' | 'nb_read_packets') => {
    const count = entry === 'nb_read_packets' ? ['-count_packets'] : [];
    const r = await ffmpegBeside('ffprobe', ['-v', 'error', ...count, '-select_streams', 'v:0', '-show_entries', `stream=${entry}`, '-of', 'csv=p=0', file]);
    if (r.status !== 0) throw new Error(`ffprobe could not count the frames of ${path.basename(file)}: ${(r.stderr || r.error?.message || '').trim()}`);
    return Number.parseInt(r.stdout.toString(), 10);
  };
  const n = (await ask('nb_frames')) || (await ask('nb_read_packets'));
  if (!(n > 0)) throw new Error(`${path.basename(file)} has no picture`);
  return n;
}

/** The file a film's sound is kept in until its picture is whole, by how it is written. */
export const SOUND_FILE: Record<Exclude<AudioCodec, 'none'>, string> = { aac: '.m4a', opus: '.webm', pcm: '.mov' };

/** A film's mix (mixFilm) encoded as `codec` at `kbps` into `out`, by itself and once for the whole film: encoded in
 * parts it would click where they meet. Answers what the mix came to; undefined, with no file, when nothing sounded. */
export async function encodeFilmSound(
  mix: Program,
  out: string,
  kbps: number,
  codec: Exclude<AudioCodec, 'none'> = 'aac',
  signal?: AbortSignal,
): Promise<{ mixed?: Mixed } | undefined> {
  const written = await writeMix(mix, [], ['-map', '0:a', ...audioArgs(codec, kbps), out], signal);
  if (!written) fs.rmSync(out, { force: true });
  return written;
}

/** Joins the parts of a film's picture (`list`, ffmpeg's: ops/export-run.ts concatList) and its sound into `out`, all
 * copied, none encoded again. Never with -shortest: when the sound's end reaches ffmpeg's muxer before the last pictures,
 * it drops them and still exits 0 (#2392). The pictures are counted, so a file with any missing, or any twice, is refused,
 * not delivered. */
export async function joinFilm(list: string, sound: string | undefined, out: string, frames: number, signal?: AbortSignal): Promise<void> {
  const index = path.extname(out) === '.webm' ? [] : ['-movflags', '+faststart'];
  const inputs = ['-f', 'concat', '-safe', '0', '-i', list, ...(sound ? ['-i', sound] : [])];
  const maps = ['-map', '0:v', ...(sound ? ['-map', '1:a'] : [])];
  const p = await ffmpegBeside(ffmpeg(), ['-v', 'error', '-y', ...inputs, ...maps, '-c', 'copy', ...index, out], { signal });
  signal?.throwIfAborted();
  if (p.status !== 0) throw new Error('ffmpeg: ' + (p.stderr.trim() || p.error?.message || `stopped by ${p.signal}`));
  const got = await pictures(out);
  if (got !== frames) throw new Error(`ffmpeg wrote ${got} of the film's ${frames} frames`);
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
