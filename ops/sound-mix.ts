// A render's sound (FR4): the composition's audio elements (and its video elements' own sound) trimmed, faded, at their volume (or keyframed gain) and
// placed at their times, mixed under the encoded picture. The engine mixes it (moga-gpu --mix, engine/src/mix.rs) from
// each sound's conformed samples (ops/sound-conform.ts), the mixer the web export mixes with in the browser
// (runtime/engine-export.ts mixSound), so the same samples give the same mix on both; ffmpeg only writes it as AAC
// (Opus in a WebM). A checkout without the engine built mixes with an ffmpeg graph instead.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import type { Sound } from '../core/types.ts';
import { ceilingAt, type Loudness, type Mixed, type SoundMaster } from '../core/sound-track.ts';
import { ffmpeg } from './ffmpeg.ts';
import { engineBinary } from './engine-render.ts';
import { CHANNELS, RATE } from './sound-conform.ts';
import { soundSamples } from './denoise-job.ts';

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
export function hasSound(f: string): boolean {
  const st = fs.statSync(f);
  const key = `${f}|${st.size}|${st.mtimeMs}`;
  let v = heard.get(key);
  if (v === undefined) {
    const r = spawnSync('ffprobe', ['-v', 'error', '-select_streams', 'a', '-show_entries', 'stream=index', '-of', 'csv=p=0', f], { encoding: 'utf8' });
    v = !r.status && r.stdout.trim().length > 0;
    heard.set(key, v);
  }
  return v;
}

/** The composition's sounds, mixed under a rendered stretch [from, from + len) seconds of the video (AAC; Opus in a WebM),
 * through its master (gain, then its true-peak limiter, docs/decisions/media.md#loudness); answers the mix's loudness, or
 * undefined when nothing sounds in the stretch. */
export async function mixSounds(
  dir: string,
  video: string,
  sounds: Sound[],
  from: number,
  len: number,
  kbps = 192,
  master: SoundMaster = {},
): Promise<Mixed | undefined> {
  // lossy sound at a low rate peaks higher once decoded: its ceiling comes down a dB
  const m: SoundMaster = master.truePeak === undefined ? master : { ...master, truePeak: ceilingAt(master.truePeak, kbps) };
  if (!fs.existsSync(engineBinary())) {
    // ffmpeg has no filter that is the engine's effect chain: a sound with effects is mixed by the engine only
    const fx = sounds.find((s) => s.effects?.length);
    if (fx) throw new Error(`${fx.id ?? fx.src} has sound effects, which only the engine mixes: run cargo build --release in engine/`);
    return mixWithFfmpeg(dir, video, sounds, from, len, kbps, m);
  }
  const mix = await engineMix(dir, sounds, from, len, m, 'f32');
  if (!mix) return;
  try {
    mux(video, ['-f', 'f32le', '-ar', String(RATE), '-ac', String(CHANNELS), '-i', mix.file], ['-map', '0:v', '-map', '1:a'], kbps);
    return mix.mixed;
  } finally {
    mix.dispose();
  }
}

/** A film's sound mixed by the engine as an export hands it to its encoder (`moga-gpu --sound`): a 32-bit float WAVE
 * of the stretch [from, from + len) seconds, through its master, with the ceiling lowered for `kbps` as mixSounds
 * lowers it. Undefined when nothing sounds in the stretch; `dispose` removes the file. */
export async function mixFilm(dir: string, sounds: Sound[], from: number, len: number, kbps = 192, master: SoundMaster = {}) {
  const m: SoundMaster = master.truePeak === undefined ? master : { ...master, truePeak: ceilingAt(master.truePeak, kbps) };
  return engineMix(dir, sounds, from, len, m, 'wav');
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
    const f = path.resolve(dir, s.src.replace(/^\//, ''));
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
    const r = spawnSync(engineBinary(), ['--mix', spec, file], { encoding: 'utf8' });
    if (r.status) throw new Error(`moga-gpu --mix: ${(r.stderr || r.error?.message || '').trim()}`);
    const said = JSON.parse(r.stdout) as { frames: number } & Partial<Mixed>;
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

/** The video with the sound `input` gives (mapped by `maps`) encoded beside its picture, in place. */
function mux(video: string, input: string[], maps: string[], kbps: number) {
  const ext = path.extname(video) || '.mp4';
  const tmp = video.slice(0, video.length - path.extname(video).length) + '.sound' + ext;
  const p = spawnSync(ffmpeg(), [
    '-v',
    'error',
    '-y',
    '-i',
    video,
    ...input,
    ...maps,
    '-c:v',
    'copy',
    '-c:a',
    // WebM carries Opus, not AAC
    ext === '.webm' ? 'libopus' : 'aac',
    '-b:a',
    `${kbps}k`,
    '-shortest',
    tmp,
  ]);
  if (p.status) throw new Error('ffmpeg: ' + p.stderr.toString().trim());
  fs.renameSync(tmp, video);
}

/** The same mix as an ffmpeg graph, where the engine is not built. Its gain steps once per decoded frame (1,024
 * samples), not at every sample as the engine's does; its master's limiter is ffmpeg's alimiter, which holds the
 * sample peak rather than the true peak, and its loudness is ffmpeg's ebur128 filter's reading of the sound written. */
function mixWithFfmpeg(dir: string, video: string, sounds: Sound[], from: number, len: number, kbps: number, master: SoundMaster): Mixed | undefined {
  const inputs: string[] = [];
  const chains: string[] = [];
  sounds.forEach((s, i) => {
    const f = path.resolve(dir, s.src.replace(/^\//, ''));
    if (!fs.existsSync(f)) throw new Error(`sound ${s.src} not found`);
    const at = (s.at ?? 0) - from;
    const skip = (s.in ?? 0) + Math.max(0, -at);
    const dur = Math.max(0, (s.dur ?? Infinity) - Math.max(0, -at));
    if (!(dur > 0) || at >= len) return;
    // a video with no sound of its own adds nothing
    if (s.video && !hasSound(f)) return;
    inputs.push('-i', f);
    const k = inputs.length / 2 - 1;
    const f2: string[] = [`atrim=start=${skip.toFixed(3)}${Number.isFinite(dur) ? ':duration=' + dur.toFixed(3) : ''}`, 'asetpts=PTS-STARTPTS'];
    if (s.fadeIn) f2.push(`afade=t=in:d=${s.fadeIn}`);
    if (s.fadeOut && Number.isFinite(dur)) f2.push(`afade=t=out:st=${Math.max(0, dur - s.fadeOut).toFixed(3)}:d=${s.fadeOut}`);
    f2.push(
      s.gain ? `volume='${gainExpr(s.gain, Math.max(0, -at))}':eval=frame` : `volume=${s.volume ?? 1}`,
      `adelay=${Math.round(Math.max(0, at) * 1000)}:all=1`,
    );
    chains.push(`[${k + 1}:a]${f2.join(',')}[a${i}]`);
  });
  if (!chains.length) return undefined;
  const labels = chains.map((c) => c.slice(c.lastIndexOf('[')));
  // amix stamps its first frame with a broken time when a delayed input starts it (ffmpeg 6.1), and the muxer then
  // cuts the sound to a fraction of a second: its frames are stamped again from their count
  const graph = [
    ...chains,
    `${labels.join('')}amix=inputs=${labels.length}:normalize=0:dropout_transition=0,asetpts=N/SR/TB,apad,atrim=duration=${len.toFixed(3)}${masterChain(master)}[mix]`,
  ].join(';');
  mux(video, inputs, ['-filter_complex', graph, '-map', '0:v', '-map', '[mix]'], kbps);
  return { loudness: measureWithFfmpeg(video), limited: 0 };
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
export function measureWithFfmpeg(file: string): Loudness {
  const r = spawnSync(ffmpeg(), ['-hide_banner', '-nostats', '-i', file, '-map', '0:a:0', '-af', 'ebur128=peak=true', '-f', 'null', '-'], { encoding: 'utf8' });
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
