// Export in the tab (DP9): every frame is painted by the stage (renderFrameIndex), pictured (stage-capture.ts) and
// encoded with WebCodecs through Mediabunny into an MP4 (H.264) or, where the browser cannot encode H.264, a WebM, with
// the audio elements (compiled into meta.sounds) mixed in Web Audio as the desktop mixes them with ffmpeg.
// Frame-exact like the desktop render: frame n is painted at n / fps, never at an accumulated time. The approach
// follows ClipCombo's export (Mediabunny CanvasSource, keyframes every 2 s, backpressure on add).
import {
  AudioBufferSource,
  BufferTarget,
  CanvasSource,
  Mp4OutputFormat,
  Output,
  QUALITY_HIGH,
  QUALITY_MEDIUM,
  WebMOutputFormat,
  getFirstEncodableAudioCodec,
  getFirstEncodableVideoCodec,
} from 'mediabunny';
import fs from 'node:fs';
import path from 'node:path';
import { gainAt, type Sound } from '../../core/types.ts';
import { ENCODE_DEFAULTS, scaleCrop, type Crop, type Encode } from '../../ops/encode.ts';
import type { Project, Target } from '../../ops/project.ts';
import { StagePage, type Theme } from './stage.ts';
import { say } from './words.ts';

export type ExportOptions = {
  theme?: Theme;
  height?: 1080 | 720;
  /** Pixel scale of the video (0.5: 960×540 for 1080p); wins over height. */
  scale?: number;
  /** draft: Mediabunny's medium quality (3 Mbps at 1080p H.264) instead of high (6 Mbps). */
  draft?: boolean;
  /** Advanced encoding (render's encode): a codec, a bitrate (or a CRF turned into one), keyframes, the sound's bitrate. */
  encode?: Encode;
  /** Keep transparency: a WebM in VP9 with its alpha (render's transparent). */
  alpha?: boolean;
  /** Only this part of the frame (composition pixels): render's alone. */
  crop?: Crop;
  /** Frames [fromFrame, toFrame) only; the whole composition by default. */
  range?: { fromFrame: number; toFrame: number };
  signal?: AbortSignal;
  onProgress?: (done: number, total: number) => void;
};
export type ExportResult = { blob: Blob; ext: 'mp4' | 'webm'; width: number; height: number; frames: number; seconds: number };

/** WebCodecs encodes to a bitrate, not a constant quality: a set bitrate is used as it is; a CRF becomes one, about
 * 6 Mbps for 1080p30 at CRF 18 (Mediabunny's high quality), halving for every 6 more; without either, final's or
 * draft's Mediabunny quality. */
function bitrateOf(e: Encode, pixels: number, fps: number, draft: boolean) {
  if (e.bitrate) return e.bitrate * 1000;
  if (e.crf === undefined) return draft ? QUALITY_MEDIUM : QUALITY_HIGH;
  return Math.round(6_000_000 * (pixels / (1920 * 1080)) * (fps / 30) * Math.pow(2, (18 - e.crf) / 6));
}

export async function exportVideo(project: Project, tg: Target, o: ExportOptions = {}): Promise<ExportResult> {
  const page = await StagePage.open(project, tg, o.theme);
  const t0 = performance.now();
  try {
    const { width, height, fps, duration } = page.meta;
    const scale = o.scale ?? Math.min(1, (o.height ?? 1080) / height);
    // encoders want even sides
    const cut = o.crop
      ? scaleCrop(o.crop, scale, width, height)
      : { x: 0, y: 0, w: Math.round((width * scale) / 2) * 2, h: Math.round((height * scale) / 2) * 2 };
    const W = cut.w;
    const H = cut.h;
    const e = o.encode ?? {};
    if (e.codec === 'prores') throw new Error(say('web.export_no_prores'));
    // transparency: VP9 in a WebM, the one codec a browser encodes alpha in
    const mp4 = o.alpha ? null : await getFirstEncodableVideoCodec(e.codec === 'h265' ? ['hevc', 'avc'] : ['avc'], { width: W, height: H });
    const codec = mp4 ?? (await getFirstEncodableVideoCodec(o.alpha ? ['vp9'] : ['vp9', 'vp8', 'av1'], { width: W, height: H }));
    if (!codec) throw new Error(say('web.export_no_codec'));
    const canvas = document.createElement('canvas');
    canvas.width = W;
    canvas.height = H;
    const g = canvas.getContext('2d')!;
    const output = new Output({ format: mp4 ? new Mp4OutputFormat({ fastStart: 'in-memory' }) : new WebMOutputFormat(), target: new BufferTarget() });
    const video = new CanvasSource(canvas, {
      codec,
      bitrate: bitrateOf(e, W * H, fps, !!o.draft),
      keyFrameInterval: e.keyframe ?? ENCODE_DEFAULTS.final.keyframe,
      latencyMode: 'quality',
      ...(o.alpha ? { alpha: 'keep' as const } : {}),
    });
    output.addVideoTrack(video, { frameRate: fps });
    const first = o.range?.fromFrame ?? 0;
    const total = Math.max(1, (o.range?.toFrame ?? Math.round(duration * fps)) - first);
    // the sound track, mixed as the desktop mixes it (ops/render.ts mixSounds): every audio element over the range
    const sounds = (project.compiled(tg).meta.sounds ?? []) as Sound[];
    const mix = sounds.length ? await mixSounds(project.dir, sounds, first / fps, total / fps) : null;
    const audioCodec =
      mix && (await getFirstEncodableAudioCodec(mp4 ? ['aac', 'opus'] : ['opus', 'vorbis'], { numberOfChannels: 2, sampleRate: mix.sampleRate }));
    const audio =
      mix && audioCodec ? new AudioBufferSource({ codec: audioCodec, bitrate: (e.audio ?? ENCODE_DEFAULTS[o.draft ? 'draft' : 'final'].audio) * 1000 }) : null;
    if (audio) output.addAudioTrack(audio);
    await output.start();
    for (let k = 0; k < total; k++) {
      const n = first + k;
      if (o.signal?.aborted) {
        await output.cancel();
        throw new Error(say('web.export_cancelled'));
      }
      const shot = await page.capture(n, scale, o.alpha);
      g.clearRect(0, 0, W, H);
      g.drawImage(shot, cut.x, cut.y, W, H, 0, 0, W, H);
      await video.add(k / fps, 1 / fps);
      o.onProgress?.(k + 1, total);
    }
    video.close();
    if (audio && mix) {
      await audio.add(mix);
      audio.close();
    }
    await output.finalize();
    const buf = (output.target as BufferTarget).buffer!;
    const ext = mp4 ? 'mp4' : 'webm';
    return { blob: new Blob([buf], { type: `video/${ext}` }), ext, width: W, height: H, frames: total, seconds: (performance.now() - t0) / 1000 };
  } finally {
    await page.close();
  }
}

/** The sound track (compiled meta.sounds) over [from, from + len) seconds as one stereo buffer: each sound trimmed (in, dur), faded, at its
 * volume and placed at its time, summed without normalising, the filter graph mixSounds gives ffmpeg on the desktop. */
async function mixSounds(dir: string, sounds: Sound[], from: number, len: number): Promise<AudioBuffer | null> {
  const rate = 48000;
  const ctx = new OfflineAudioContext(2, Math.max(1, Math.ceil(len * rate)), rate);
  let any = false;
  for (const s of sounds) {
    const f = path.resolve(dir, s.src.replace(/^\//, ''));
    if (!fs.existsSync(f)) throw new Error(`sound ${s.src} not found`);
    const at = (s.at ?? 0) - from;
    const skip = (s.in ?? 0) + Math.max(0, -at);
    const dur = Math.max(0, (s.dur ?? Infinity) - Math.max(0, -at));
    if (!(dur > 0) || at >= len) continue;
    const bytes = fs.readFileSync(f) as Uint8Array;
    const buf = await ctx.decodeAudioData(bytes.slice().buffer);
    const play = Math.min(Number.isFinite(dur) ? dur : Infinity, buf.duration - skip, len - Math.max(0, at));
    if (!(play > 0)) continue;
    const src = ctx.createBufferSource();
    src.buffer = buf;
    const gain = ctx.createGain();
    const t0 = Math.max(0, at);
    const v = s.gain ? 1 : (s.volume ?? 1);
    gain.gain.setValueAtTime(s.fadeIn ? 0 : v, t0);
    if (s.fadeIn) gain.gain.linearRampToValueAtTime(v, t0 + s.fadeIn);
    if (s.fadeOut && Number.isFinite(dur)) {
      gain.gain.setValueAtTime(v, t0 + Math.max(0, dur - s.fadeOut));
      gain.gain.linearRampToValueAtTime(0, t0 + dur);
    }
    // a keyframed volume: a second gain that follows its points
    const env = ctx.createGain();
    const off = Math.max(0, -at);
    env.gain.setValueAtTime(s.gain ? gainAt(s, off) : 1, t0);
    for (const [t, g] of s.gain ?? []) if (t > off) env.gain.linearRampToValueAtTime(g, t0 + t - off);
    src.connect(env).connect(gain).connect(ctx.destination);
    src.start(t0, skip, play);
    any = true;
  }
  return any ? ctx.startRendering() : null;
}
