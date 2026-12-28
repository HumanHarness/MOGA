// Writes a file to the origin private file system (OPFS) from a dedicated worker, with a sync access handle. The tab
// writes with createWritable where the browser has it (store.ts); Safari before 26 (iOS 18 and earlier) has
// getFileHandle but no createWritable, and there createSyncAccessHandle, which only a worker may call, is the way to
// write. Safari 15.2–16 returned promises from the handle's methods (an older draft of the standard), so each is awaited.
import { writeFile } from './opfs-dir.ts';

/** The end of a file's name while it is written beside the file it replaces (store.ts reads it too). */
const TMP = '.moga-tmp';
export type WriteRequest = { id: number; path: string; data: Uint8Array };
export type WriteReply = { id: number; error?: string; quota?: boolean };

type SyncHandle = {
  truncate(size: number): unknown;
  write(data: Uint8Array, opts: { at: number }): unknown;
  flush(): unknown;
  close(): unknown;
};

type Moving = { move?(dir: FileSystemDirectoryHandle, name: string): Promise<void> };

async function writeWhole(file: FileSystemFileHandle, data: Uint8Array) {
  const handle = await (file as unknown as { createSyncAccessHandle(): Promise<SyncHandle> }).createSyncAccessHandle();
  try {
    await handle.truncate(0);
    if ((await handle.write(data, { at: 0 })) !== data.byteLength) throw new Error('Incomplete OPFS write');
    await handle.flush();
  } finally {
    await handle.close();
  }
}

self.onmessage = async (e: MessageEvent<WriteRequest>) => {
  const { id, path, data } = e.data;
  try {
    let dir = await navigator.storage.getDirectory();
    const parts = path.split('/');
    for (const p of parts.slice(0, -1)) dir = await dir.getDirectoryHandle(p, { create: true });
    const name = parts.at(-1)!;
    // written beside the file, then moved over it, so a tab ended mid-write leaves the old file whole (store.ts boot
    // drops the half-written one). A browser that cannot move a file, or will not move one over another, has it
    // written in place, as before.
    const tmp = await dir.getFileHandle(name + TMP, { create: true });
    await writeWhole(tmp, data);
    let moved = false;
    if (typeof (tmp as Moving).move === 'function') {
      try {
        await (tmp as Moving).move!(dir, name);
        moved = true;
      } catch {
        // not over an existing file in this browser
      }
    }
    if (!moved) {
      await writeFile(dir, name, (file) => writeWhole(file, data));
      await dir.removeEntry(name + TMP).catch(() => {});
    }
    self.postMessage({ id } satisfies WriteReply);
  } catch (err) {
    self.postMessage({
      id,
      quota: (err as Error)?.name === 'QuotaExceededError',
      error: err instanceof Error ? `${err.name}: ${err.message}` : String(err),
    } satisfies WriteReply);
  }
};
