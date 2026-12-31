// Where the Studio's page is on this computer, for the links an agent hands a person (`link`): the address, key and all,
// of the `moga serve` these operations run in or found. The desktop app's own MOGA says none: its links open the app.
import fs from 'node:fs';
import path from 'node:path';

let page: string | undefined;

/** The folder of ffmpeg and ffprobe that the desktop app carries beside the MOGA at `from` (<engine>/moga beside
 * <engine>/bin), or null when that MOGA is not a desktop app's. */
export function desktopBin(from: string): string | null {
  const bin = path.join(from, '..', 'bin');
  return fs.existsSync(path.join(bin, `ffmpeg${process.platform === 'win32' ? '.exe' : ''}`)) ? bin : null;
}

/** Says the page is served at `url`, by the MOGA at `from` when that is another process's. */
export const servedAt = (url: string, from?: string) => void (page = from && desktopBin(from) ? undefined : url);
export const studioPage = (): string | undefined => (process.env.MOGA_DESKTOP === '1' ? undefined : page);
