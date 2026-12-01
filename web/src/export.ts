// Export in the tab (DP9): every frame is painted by the stage (renderFrameIndex), pictured (stage-capture.ts) and
// encoded with WebCodecs through Mediabunny into an MP4 (H.264) or, where the browser cannot encode H.264, a WebM.
// Frame-exact like the desktop render: frame n is painted at n / fps, never at an accumulated time. The approach
// follows ClipCombo's export (Mediabunny CanvasSource, keyframes every 2 s, backpressure on add).
import { BufferTarget, CanvasSource, Mp4OutputFormat, Output, QUALITY_HIGH, WebMOutputFormat, getFirstEncodableVideoCodec } from 'mediabunny';
import type { Project, Target } from '../../ops/project.ts';
import { StagePage, type Theme } from './stage.ts';

export type ExportOptions = { theme?: Theme; height?: 1080 | 720; signal?: AbortSignal; onProgress?: (done: number, total: number) => void };
export type ExportResult = { blob: Blob; ext: 'mp4' | 'webm'; frames: number; seconds: number };

export async function exportVideo(project: Project, tg: Target, o: ExportOptions = {}): Promise<ExportResult> {
  const page = await StagePage.open(project, tg, o.theme);
  const t0 = performance.now();
  try {
    const { width, height, fps, duration } = page.meta;
    const scale = Math.min(1, (o.height ?? 1080) / height);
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
    const video = new CanvasSource(canvas, { codec, bitrate: QUALITY_HIGH, keyFrameInterval: 2, latencyMode: 'quality' });
    output.addVideoTrack(video, { frameRate: fps });
    await output.start();
    const total = Math.max(1, Math.round(duration * fps));
    for (let n = 0; n < total; n++) {
      if (o.signal?.aborted) {
        await output.cancel();
        throw new Error('已取消导出');
      }
      const shot = await page.capture(n, scale);
      g.clearRect(0, 0, W, H);
      g.drawImage(shot, 0, 0, W, H);
      await video.add(n / fps, 1 / fps);
      o.onProgress?.(n + 1, total);
    }
    video.close();
    await output.finalize();
    const buf = (output.target as BufferTarget).buffer!;
    const ext = mp4 ? 'mp4' : 'webm';
    return { blob: new Blob([buf], { type: `video/${ext}` }), ext, frames: total, seconds: (performance.now() - t0) / 1000 };
  } finally {
    await page.close();
  }
}
