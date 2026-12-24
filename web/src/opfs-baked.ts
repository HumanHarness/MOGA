import { makeRoom, type FrameUse } from './site-frames.ts';

const quota = (error: unknown) => (error as Error | null)?.name === 'QuotaExceededError';
const FRAME = /^(project|home\/(?:\.moga\/)?projects\/[^/]+)\/out\/baked\/(engine|pages)\/[0-9a-f]{32}\.rgba\.z$/;
/** Freed at once when storage is full, so a run of writes does not look through storage for each. */
const ROOM = 64 * 2 ** 20;

/** Writes `rel` (`bytes` long); refused for want of room, frames of the site give theirs (site-frames.ts) and it is
 * written once more. A frame that still has no room is dropped (false). Any other file still refused throws, and
 * reaches the mirror's retry queue. */
export async function writeWithFrameEviction(
  root: FileSystemDirectoryHandle,
  rel: string,
  bytes: number,
  write: () => Promise<void>,
  use: FrameUse,
): Promise<boolean> {
  const frame = FRAME.test(rel);
  try {
    await write();
    return true;
  } catch (error) {
    if (!quota(error)) throw error;
    // the file being written is not one to remove for it
    const freed = await makeRoom(root, Math.max(ROOM, bytes), { ...use, busy: (p) => p === rel || use.busy(p) }, !frame);
    try {
      // Nothing freed: writing again would only be refused again.
      if (!freed) throw error;
      await write();
      return true;
    } catch (again) {
      if (!quota(again) || !frame) throw again;
      if (!use.busy(rel)) use.discard(rel);
      return false;
    }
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
