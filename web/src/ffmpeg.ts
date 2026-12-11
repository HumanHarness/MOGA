// ops/ffmpeg.ts in the browser (DP9): no program runs in a tab. What ffmpeg does on the desktop, the tab does with the
// browser's own decoders and encoders (media.ts, export.ts, sheet.ts), so doctor reports it met; a step that still asks
// for ffmpeg says it needs the desktop app.
export const FFMPEG_INSTALL: Record<'darwin' | 'linux' | 'win32', string> = { darwin: '', linux: '', win32: '' };

export function ffmpeg(): string {
  throw new Error('this step runs ffmpeg, which a browser tab cannot: it needs the MOGA desktop app (or `npx moga-studio`)');
}

export function ffmpegStatus(): { ok: boolean; detail: string; install: string } {
  return { ok: true, detail: 'this browser tab decodes and encodes video itself (WebCodecs)', install: '' };
}

export const STALL_MS = 60_000;
export class FfmpegError extends Error {
  readonly cmd: string;
  constructor(cmd: string, message: string) {
    super(`${cmd}: ${message}`);
    this.cmd = cmd;
  }
}
export function runFfmpeg(cmd: string, _args: string[], _o: { signal?: AbortSignal; stallMs?: number } = {}): Promise<string> {
  return Promise.reject(new FfmpegError(cmd, 'a browser tab cannot run it: it needs the MOGA desktop app (or `npx moga-studio`)'));
}
