// Export in the tab (DP9): every frame is painted by the stage (renderFrameIndex), pictured (stage-capture.ts) and
// encoded with WebCodecs through Mediabunny into an MP4 (H.264) or, where the browser cannot encode H.264, a WebM, with
// meta.sounds mixed in Web Audio as the desktop mixes them with ffmpeg.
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
import type { Sound } from '../../core/types.ts';
import type { Project, Target } from '../../ops/project.ts';
import { StagePage, type Theme } from './stage.ts';

export type ExportOptions = {
  theme?: Theme;
  height?: 1080 | 720;
  /** Pixel scale of the video (0.5: 960×540 for 1080p); wins over height. */
  scale?: number;
  /** draft: Mediabunny's medium quality (3 Mbps at 1080p H.264) instead of high (6 Mbps). */
  draft?: boolean;
  /** Frames [fromFrame, toFrame) only; the whole composition by default. */
  range?: { fromFrame: number; toFrame: number };
  signal?: AbortSignal;
  onProgress?: (done: number, total: number) => void;
};
export type ExportResult = { blob: Blob; ext: 'mp4' | 'webm'; frames: number; seconds: number };

export async function exportVideo(project: Project, tg: Target, o: ExportOptions = {}): Promise<ExportResult> {
  const page = await StagePage.open(project, tg, o.theme);
  const t0 = performance.now();
  try {
    const { width, height, fps, duration } = page.meta;
    const scale = o.scale ?? Math.min(1, (o.height ?? 1080) / height);
    // encoders want even sides
    const W = Math.round((width * scale) / 2) * 2;
    const H = Math.round((height * scale) / 2) * 2;
    const mp4 = await getFirstEncodableVideoCodec(['avc'], { width: W, height: H });
    const codec = mp4 ?? (await getFirstEncodableVideoCodec(['vp9', 'vp8', 'av1'], { width: W, height: H }));
    if (!codec) throw new Error('这个浏览器不能编码视频（没有 WebCodecs 编码器）。请换用新版 Chrome、Edge 或 Safari。');
    const canvas = document.createElement('canvas');
    canvas.width = W;
    canvas.height = H;
    const g = canvas.getContext('2d')!;
    const output = new Output({ format: mp4 ? new Mp4OutputFormat({ fastStart: 'in-memory' }) : new WebMOutputFormat(), target: new BufferTarget() });
    const video = new CanvasSource(canvas, { codec, bitrate: o.draft ? QUALITY_MEDIUM : QUALITY_HIGH, keyFrameInterval: 2, latencyMode: 'quality' });
    output.addVideoTrack(video, { frameRate: fps });
    const first = o.range?.fromFrame ?? 0;
    const total = Math.max(1, (o.range?.toFrame ?? Math.round(duration * fps)) - first);
    // the sound track, mixed as the desktop mixes it (ops/render.ts mixSounds): meta.sounds over the range
    const sounds = (project.compiled(tg).meta.sounds ?? []) as Sound[];
    const mix = sounds.length ? await mixSounds(project.dir, sounds, first / fps, total / fps) : null;
    const audioCodec =
      mix && (await getFirstEncodableAudioCodec(mp4 ? ['aac', 'opus'] : ['opus', 'vorbis'], { numberOfChannels: 2, sampleRate: mix.sampleRate }));
    const audio = mix && audioCodec ? new AudioBufferSource({ codec: audioCodec, bitrate: 192_000 }) : null;
    if (audio) output.addAudioTrack(audio);
    await output.start();
    for (let k = 0; k < total; k++) {
      const n = first + k;
      if (o.signal?.aborted) {
        await output.cancel();
        throw new Error('已取消导出');
      }
      const shot = await page.capture(n, scale);
      g.clearRect(0, 0, W, H);
      g.drawImage(shot, 0, 0, W, H);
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
    return { blob: new Blob([buf], { type: `video/${ext}` }), ext, frames: total, seconds: (performance.now() - t0) / 1000 };
  } finally {
    await page.close();
  }
}

/** meta.sounds over [from, from + len) seconds as one stereo buffer: each sound trimmed (in, dur), faded, at its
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
    const v = s.volume ?? 1;
    gain.gain.setValueAtTime(s.fadeIn ? 0 : v, t0);
    if (s.fadeIn) gain.gain.linearRampToValueAtTime(v, t0 + s.fadeIn);
    if (s.fadeOut && Number.isFinite(dur)) {
      gain.gain.setValueAtTime(v, t0 + Math.max(0, dur - s.fadeOut));
      gain.gain.linearRampToValueAtTime(0, t0 + dur);
    }
    src.connect(gain).connect(ctx.destination);
    src.start(t0, skip, play);
    any = true;
  }
  return any ? ctx.startRendering() : null;
}
