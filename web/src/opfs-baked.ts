import { dirFor } from './opfs-dir.ts';

const quota = (error: unknown) => (error as Error | null)?.name === 'QuotaExceededError';

/** One project lock, one bounded scan, one retry. Only the renderer's flat frame files
 * are disposable. A failed document write must still reach the mirror's retry queue. */
export async function writeWithFrameEviction(
  root: FileSystemDirectoryHandle,
  folder: string | null,
  rel: string,
  write: () => Promise<void>,
  busy: (path: string) => boolean,
  discard: (path: string) => void,
): Promise<boolean> {
  try {
    await write();
    return true;
  } catch (error) {
    if (!folder || !quota(error)) throw error;
  }
  const prefix = folder + '/out/baked/';
  let scanned = 0,
    removed = 0;
  for (const kind of ['pages', 'engine']) {
    const path = prefix + kind + '/';
    try {
      const { dir } = await dirFor(root, path + '-', false);
      for await (const [name, file] of dir as unknown as AsyncIterable<[string, FileSystemHandle]>) {
        if (++scanned > 64 || removed === 8) break;
        const candidate = path + name;
        if (file.kind !== 'file' || !/^[0-9a-f]{32}\.rgba\.z$/.test(name) || candidate === rel || busy(candidate)) continue;
        await dir.removeEntry(name);
        removed++;
        if (!busy(candidate)) discard(candidate);
      }
    } catch {
      // Missing, in use, or already evicted. The write below is authoritative.
    }
  }
  try {
    await write();
    return true;
  } catch (error) {
    if (!quota(error) || !rel.startsWith(prefix) || !/^(engine|pages)\/[0-9a-f]{32}\.rgba\.z$/.test(rel.slice(prefix.length))) throw error;
    if (!busy(rel)) discard(rel);
    return false;
  }
}
