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
import { ffmpeg } from './ffmpeg.ts';
import { engineBinary } from './engine-render.ts';
import { CHANNELS, RATE, conformSound } from './sound-conform.ts';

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

/** The composition's sounds, mixed under a rendered stretch [from, from + len) seconds of the video (AAC; Opus in a WebM). */
export async function mixSounds(dir: string, video: string, sounds: Sound[], from: number, len: number, kbps = 192) {
  if (!fs.existsSync(engineBinary())) return mixWithFfmpeg(dir, video, sounds, from, len, kbps);
  const placed: Sound[] = [];
  for (const s of sounds) {
    const f = path.resolve(dir, s.src.replace(/^\//, ''));
    if (!fs.existsSync(f)) throw new Error(`sound ${s.src} not found`);
    const at = s.at ?? 0;
    // one that plays only outside the stretch is not decoded for it
    if (at >= from + len || at + (s.dur ?? Infinity) <= from) continue;
    placed.push({ ...s, src: (await conformSound(dir, f)).file });
  }
  if (!placed.length) return;
  const work = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-mix-'));
  try {
    const spec = path.join(work, 'mix.json');
    const pcm = path.join(work, 'mix.f32');
    fs.writeFileSync(spec, JSON.stringify({ sounds: placed, from, len }));
    const m = spawnSync(engineBinary(), ['--mix', spec, pcm], { encoding: 'utf8' });
    if (m.status) throw new Error(`moga-gpu --mix: ${(m.stderr || m.error?.message || '').trim()}`);
    if (!(JSON.parse(m.stdout) as { frames: number }).frames) return;
    mux(video, ['-f', 'f32le', '-ar', String(RATE), '-ac', String(CHANNELS), '-i', pcm], ['-map', '0:v', '-map', '1:a'], kbps);
  } finally {
    fs.rmSync(work, { recursive: true, force: true });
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
 * samples), not at every sample as the engine's does. */
function mixWithFfmpeg(dir: string, video: string, sounds: Sound[], from: number, len: number, kbps = 192) {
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
  if (!chains.length) return;
  const labels = chains.map((c) => c.slice(c.lastIndexOf('[')));
  // amix stamps its first frame with a broken time when a delayed input starts it (ffmpeg 6.1), and the muxer then
  // cuts the sound to a fraction of a second: its frames are stamped again from their count
  const graph = [
    ...chains,
    `${labels.join('')}amix=inputs=${labels.length}:normalize=0:dropout_transition=0,asetpts=N/SR/TB,apad,atrim=duration=${len.toFixed(3)}[mix]`,
  ].join(';');
  mux(video, inputs, ['-filter_complex', graph, '-map', '0:v', '-map', '[mix]'], kbps);
}
