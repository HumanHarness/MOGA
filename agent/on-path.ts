// A program looked up on the PATH, as a shell finds it. Looked up here rather than by `where` or `which`: opening a
// project asks for Claude Code and Codex several times, and on Windows each `where` took about 50 ms, during which the
// serve answered nothing else and the project's first picture waited (#2788).
import fs from 'node:fs';
import path from 'node:path';

/** Where the program `bin` is, or undefined when no folder of the PATH holds one that runs. */
export function programOnPath(bin: string): string | undefined {
  const windows = process.platform === 'win32';
  // on Windows a name runs by its extension, in the order Windows tries them. Not read from PATHEXT, which the desktop
  // app's serve may be started with cut short (studio/features/engine.ts)
  const names = windows ? ['.com', '.exe', '.bat', '.cmd'].map((ext) => bin + ext) : [bin];
  for (const quoted of (process.env.PATH ?? '').split(path.delimiter)) {
    const dir = windows ? quoted.replaceAll('"', '') : quoted;
    if (!dir) continue;
    for (const name of names) {
      const file = path.join(dir, name);
      if (runs(file, windows)) return file;
    }
  }
}

function runs(file: string, windows: boolean): boolean {
  try {
    if (!fs.statSync(file, { throwIfNoEntry: false })?.isFile()) return false;
    if (!windows) fs.accessSync(file, fs.constants.X_OK);
    return true;
  } catch {
    // a folder of the PATH this person may not read, or a file they may not run
    return false;
  }
}
