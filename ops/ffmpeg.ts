// ffmpeg, which encoding and reading footage need beyond MOGA's npm packages (Chromium: ops/chromium.ts). Installed
// with npm (`npx -y @botharness/moga mcp`), it may not be on the PATH yet; an error then says how to get it.
import { spawnSync } from 'node:child_process';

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
