// ffmpeg, which encoding and reading footage need beyond MOGA's npm packages (Chromium: ops/chromium.ts). Installed
// with npm (`npx -y moga-studio mcp`), it may not be on the PATH yet; an error then says how to get it.
import { spawn, spawnSync, type ChildProcess } from 'node:child_process';

/** The command that installs ffmpeg (with ffprobe) on each system. */
export const FFMPEG_INSTALL: Record<'darwin' | 'linux' | 'win32', string> = {
  darwin: 'brew install ffmpeg',
  linux: 'sudo apt install ffmpeg',
  win32: 'winget install ffmpeg',
};
const FFMPEG_HINT = `MOGA encodes video and reads footage with ffmpeg, which is not on the PATH. Install it (macOS: ${FFMPEG_INSTALL.darwin}; Debian/Ubuntu: ${FFMPEG_INSTALL.linux}; Windows: ${FFMPEG_INSTALL.win32}) and run again; the doctor operation (moga doctor) checks it.`;
let found = false; // once found it stays; missing, it is looked for again on the next call (installed meanwhile)

/** The ffmpeg to run; missing from the PATH, an error that says how to install it. */
export function ffmpeg(): string {
  found ||= !spawnSync('ffmpeg', ['-version'], { stdio: 'ignore' }).error;
  if (!found) throw new Error(FFMPEG_HINT);
  return 'ffmpeg';
}

/** Whether ffmpeg and ffprobe are on the PATH, with ffmpeg's version, and the command that installs them here. */
export function ffmpegStatus(): { ok: boolean; detail: string; install: string } {
  const install = FFMPEG_INSTALL[process.platform as keyof typeof FFMPEG_INSTALL] ?? FFMPEG_INSTALL.linux;
  const v = spawnSync('ffmpeg', ['-version'], { encoding: 'utf8' });
  if (v.error) return { ok: false, detail: 'ffmpeg is not on the PATH', install };
  if (spawnSync('ffprobe', ['-version'], { stdio: 'ignore' }).error) return { ok: false, detail: 'ffprobe is not on the PATH', install };
  found = true;
  return { ok: true, detail: v.stdout.split('\n')[0].replace(/ Copyright.*/, ''), install };
}

// ---- running ffmpeg or ffprobe in the background (proxies, the stills of video layers, decoded sound): a run that
// stops making progress is ended instead of holding its queue for ever, a stopped one is killed, and none outlives MOGA.
/** How long a run may go without a sign of progress (ffmpeg's progress lines, ffprobe's output) before it is ended. */
export const STALL_MS = 60_000;
/** The end of what a run said on stderr, kept for its error (a long run says a lot). */
const ERR_KEEP = 8 * 1024;
const live = new Set<ChildProcess>();
let exitHooked = false;
const killAll = () => {
  for (const p of live) p.kill('SIGKILL');
};

export class FfmpegError extends Error {
  readonly cmd: string;
  constructor(cmd: string, message: string) {
    super(`${cmd}: ${message}`);
    this.cmd = cmd;
  }
}

/** Runs `cmd` (ffmpeg's path, or 'ffprobe') with `args`; its stdout once it ends well. Fails with what it said when it
 * ends badly, when it shows no progress for `stallMs`, or with the signal's reason when stopped (it is killed). ffmpeg
 * is asked for progress lines (`-progress pipe:2`), so a long encode that is moving is never taken for a stalled one. */
export function runFfmpeg(cmd: string, args: string[], o: { signal?: AbortSignal; stallMs?: number } = {}): Promise<string> {
  if (!exitHooked) {
    exitHooked = true;
    process.once('exit', killAll);
  }
  return new Promise<string>((ok, fail) => {
    if (o.signal?.aborted) return fail(o.signal.reason);
    const isProbe = /ffprobe(\.exe)?$/.test(cmd);
    const p = spawn(cmd, isProbe ? args : ['-nostats', '-progress', 'pipe:2', ...args], { windowsHide: true });
    live.add(p);
    const out: Buffer[] = [];
    let err = '';
    let why: Error | null = null;
    const end = (e: Error) => {
      why ??= e;
      p.kill('SIGKILL');
    };
    const timer = setTimeout(() => end(new FfmpegError(cmd, `no progress for ${(o.stallMs ?? STALL_MS) / 1000} s, ended`)), o.stallMs ?? STALL_MS);
    const moved = () => timer.refresh();
    const stop = () => end(o.signal!.reason ?? new Error('stopped'));
    o.signal?.addEventListener('abort', stop, { once: true });
    p.stdout.on('data', (d: Buffer) => (out.push(d), moved()));
    p.stderr.on('data', (d: Buffer) => {
      moved();
      // progress lines (key=value) are a heartbeat, not what went wrong
      const said = String(d)
        .split('\n')
        .filter((l) => l && !/^\w+=/.test(l))
        .join('\n');
      if (said) err = (err + said + '\n').slice(-ERR_KEEP);
    });
    let settled = false;
    const settle = (e: Error | null) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      live.delete(p);
      o.signal?.removeEventListener('abort', stop);
      if (e) fail(e);
      else ok(Buffer.concat(out).toString());
    };
    p.on('error', (e) => settle(new FfmpegError(cmd, e.message)));
    p.on('close', (code, sig) => settle(why ?? (code === 0 ? null : new FfmpegError(cmd, err.trim() || `exit ${code ?? sig}`))));
  });
}
