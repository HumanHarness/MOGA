// ops/ffmpeg.ts in the browser (DP9): no program runs in a tab. What ffmpeg does on the desktop, the tab does with the
// browser's own decoders and encoders (media.ts, export.ts, sheet.ts), so doctor reports it met; a step that still asks
// for ffmpeg says it needs the desktop app.
import { ffprobe } from './media.ts';

export const FFMPEG_INSTALL: Record<'darwin' | 'linux' | 'win32', string> = { darwin: '', linux: '', win32: '' };

export function ffmpeg(): string {
  throw new Error('this step runs ffmpeg, which a browser tab cannot: it needs the MOGA desktop app (or `npx moga-studio`)');
}

export const softwareH264 = (): 'libx264' | 'libopenh264' => 'libx264';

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
export class FfmpegMemoryError extends FfmpegError {
  readonly code = 'media/memory';
  readonly args = {};
}
const refused = (cmd: string) => new FfmpegError(cmd, 'a browser tab cannot run it: it needs the MOGA desktop app (or `npx moga-studio`)');
export function runFfmpeg(cmd: string, _args: string[], _o: { signal?: AbortSignal; stallMs?: number } = {}): Promise<string> {
  return Promise.reject(refused(cmd));
}
export function runFfmpegBytes(cmd: string, _args: string[], _o: { signal?: AbortSignal; stallMs?: number } = {}): Promise<Uint8Array> {
  return Promise.reject(refused(cmd));
}
// what a for await over the desktop's stream meets here: the same refusal at its first read
export function streamFfmpeg(cmd: string, _args: string[], _o: { signal?: AbortSignal; stallMs?: number } = {}): AsyncIterable<Uint8Array> {
  return { [Symbol.asyncIterator]: () => ({ next: () => Promise.reject(refused(cmd)) }) };
}

/** No program starts in a tab, so there is nothing to place. */
export function placeChildren(_place: (pid: number) => void): void {}

/** No program starts in a tab, so no background run is throttled and nothing is said. */
export const throttled = { say: (_why: string) => {} };

export function withFfmpegBudget<T>(run: () => Promise<T>): Promise<T> {
  return run();
}
export function holdFfmpeg(cmd: string): never {
  throw refused(cmd);
}
export function holdFfmpegSoon(cmd: string): Promise<never> {
  return Promise.reject(refused(cmd));
}
export function startFfmpeg<T>(cmd: string, _start: () => T): never {
  throw refused(cmd);
}
export async function ffmpegBeside(cmd: string, args: string[], _options?: unknown) {
  const r = ffmpegSync(cmd, args);
  return { ...r, stdout: Buffer.from(r.stdout), stderr: String(r.stderr) };
}
export function ffmpegPiped(): Promise<never> {
  return Promise.reject(refused('ffmpeg'));
}
export function ffmpegSync(cmd: string, args: string[], _options?: unknown) {
  // Like the child_process shim, answer from facts read ahead by the tab.
  if (cmd === 'ffprobe') return ffprobe(args);
  throw refused(cmd);
}
