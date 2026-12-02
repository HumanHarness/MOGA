// ffmpeg, which encoding and reading footage need beyond MOGA's npm packages (Chromium: ops/chromium.ts). Installed
// with npm (`npx -y moga mcp`), it may not be on the PATH yet; an error then says how to get it.
import { spawnSync } from 'node:child_process';

const FFMPEG_HINT =
  'MOGA encodes video and reads footage with ffmpeg, which is not on the PATH. Install it (macOS: brew install ffmpeg; Debian/Ubuntu: sudo apt install ffmpeg; Windows: winget install ffmpeg) and run again.';
let found = false; // once found it stays; missing, it is looked for again on the next call (installed meanwhile)

/** The ffmpeg to run; missing from the PATH, an error that says how to install it. */
export function ffmpeg(): string {
  found ||= !spawnSync('ffmpeg', ['-version'], { stdio: 'ignore' }).error;
  if (!found) throw new Error(FFMPEG_HINT);
  return 'ffmpeg';
}
