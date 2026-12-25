// The system's Trash (FR1): a project deleted from the start screen goes there where the computer has one, so it can be
// put back. macOS: its `trash` command (macOS 14 and later), else Finder; Windows: the Recycle Bin, through .NET from
// PowerShell; Linux: `gio trash`, else the freedesktop.org Trash under the data home. Anywhere else (the web version's
// browser) there is no Trash, and toTrash says so: the caller then asks whether to delete it for good.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { runBeside } from './run-beside.ts';

const ran = async (cmd: string, args: string[], env?: NodeJS.ProcessEnv) =>
  (await runBeside(cmd, args, { timeout: 60_000, env: env ? { ...process.env, ...env } : process.env })).status === 0;

/** The freedesktop.org Trash: the folder moves into <data home>/Trash/files with a .trashinfo saying where it was. A
 * rename only, so a folder on another disk is not moved (false). */
function freedesktop(dir: string): boolean {
  const root = path.join(process.env.XDG_DATA_HOME || path.join(os.homedir(), '.local', 'share'), 'Trash');
  try {
    fs.mkdirSync(path.join(root, 'files'), { recursive: true });
    fs.mkdirSync(path.join(root, 'info'), { recursive: true });
    const base = path.basename(dir);
    let name = base;
    for (let n = 2; fs.existsSync(path.join(root, 'files', name)) || fs.existsSync(path.join(root, 'info', `${name}.trashinfo`)); n++) name = `${base}.${n}`;
    const info = path.join(root, 'info', `${name}.trashinfo`);
    const date = new Date().toISOString().slice(0, 19);
    fs.writeFileSync(info, `[Trash Info]\nPath=${encodeURI(dir)}\nDeletionDate=${date}\n`);
    try {
      fs.renameSync(dir, path.join(root, 'files', name));
      return true;
    } catch {
      fs.rmSync(info, { force: true });
      return false;
    }
  } catch {
    return false;
  }
}

/** Moves a folder to the system's Trash. Throws, with why, where it cannot (no Trash here, or it refused). */
export async function toTrash(dir: string): Promise<void> {
  const d = path.resolve(dir);
  const p = process.platform as string;
  const done =
    p === 'darwin'
      ? (fs.existsSync('/usr/bin/trash') && (await ran('/usr/bin/trash', [d]))) ||
        (await ran('osascript', ['-e', 'on run argv', '-e', 'tell application "Finder" to delete (POSIX file (item 1 of argv) as alias)', '-e', 'end run', d]))
      : p === 'win32'
        ? await ran(
            'powershell.exe',
            [
              '-NoProfile',
              '-NonInteractive',
              '-Command',
              "Add-Type -AssemblyName Microsoft.VisualBasic; [Microsoft.VisualBasic.FileIO.FileSystem]::DeleteDirectory($env:MOGA_TRASH, 'OnlyErrorDialogs', 'SendToRecycleBin')",
            ],
            { MOGA_TRASH: d },
          )
        : p === 'linux' || p === 'freebsd' || p === 'openbsd'
          ? (await ran('gio', ['trash', d])) || freedesktop(d)
          : false;
  if (!done || fs.existsSync(d)) throw new Error(`could not move ${d} to the Trash on this computer: delete it for good with trash: false`);
}
