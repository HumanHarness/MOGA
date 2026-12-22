import { dirFor } from './opfs-dir.ts';

const quota = (error: unknown) => (error as Error | null)?.name === 'QuotaExceededError';

/** One project lock, one bounded scan, and one retry when the scan freed a file. Only the
 * renderer's flat frame files are disposable. A failed document write must still reach the mirror's retry queue. */
export async function writeWithFrameEviction(
  root: FileSystemDirectoryHandle,
  folder: string | null,
  rel: string,
  write: () => Promise<void>,
  busy: (path: string) => boolean,
  discard: (path: string) => void,
): Promise<boolean> {
  let refused: unknown;
  try {
    await write();
    return true;
  } catch (error) {
    if (!folder || !quota(error)) throw error;
    refused = error;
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
      // Missing, in use, or already evicted.
    }
  }
  try {
    // Nothing freed: writing again would only be refused again.
    if (!removed) throw refused;
    await write();
    return true;
  } catch (error) {
    if (!quota(error) || !rel.startsWith(prefix) || !/^(engine|pages)\/[0-9a-f]{32}\.rgba\.z$/.test(rel.slice(prefix.length))) throw error;
    if (!busy(rel)) discard(rel);
    return false;
  }
}

/** The existing MOG2 envelope binds its payload to a cache filename. Check it
 * before replacing any earlier file, including chunk count, boundaries and magic. */
export async function validFrame(name: string, bytes: Uint8Array) {
  if (bytes.length < 40 || bytes.length > 64 * 1024 * 1024) return false;
  const d = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const n = d.getUint32(28, true);
  if (d.getUint32(0) !== 0x4d4f4732 || !n || n > 8 || d.getUint32(24, true) > 1 || 32 + 4 * n >= bytes.length) return false;
  let offset = 32 + 4 * n;
  for (let i = 0; i < n; i++) {
    const size = d.getUint32(32 + i * 4, true);
    if (size < 4 || offset + size > bytes.length || d.getUint32(offset) !== 0x28b52ffd) return false;
    offset += size;
  }
  if (offset !== bytes.length) return false;
  const h = await (await import('hash-wasm')).createXXHash128();
  const digest = h.init().update(name).update(bytes.subarray(20)).digest('binary');
  return digest.every((b, i) => b === bytes[4 + i]);
}
