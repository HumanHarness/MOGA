// A small JSON file in the MOGA home (projects.json, settings.json, providers.json, …) is read by every MOGA process at
// once: the Studio's server, the CLI, each agent's MCP server. Written in place, a reader can come in between the
// truncate and the write and find half a file. Written beside it and renamed over it, a reader sees the old file or
// the new one, never a part.
import fs from 'node:fs';

export function writeFileAtomic(file: string, data: string, options: { mode?: number } = {}) {
  const tmp = `${file}.${process.pid}.${Math.random().toString(36).slice(2)}.tmp`;
  fs.writeFileSync(tmp, data, options);
  // Windows refuses the rename for a moment while another process has the file open: try again, then write in place
  for (let k = 0; ; k++) {
    try {
      return fs.renameSync(tmp, file);
    } catch (e) {
      const code = (e as NodeJS.ErrnoException).code;
      if ((code !== 'EPERM' && code !== 'EBUSY' && code !== 'EACCES') || k >= 5) {
        fs.rmSync(tmp, { force: true });
        if (code === 'EPERM' || code === 'EBUSY' || code === 'EACCES') return fs.writeFileSync(file, data, options);
        throw e;
      }
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 10 * (k + 1));
    }
  }
}
