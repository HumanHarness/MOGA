// Writes a file to the origin private file system (OPFS) from a dedicated worker, with a sync access handle. The tab
// writes with createWritable where the browser has it (store.ts); Safari before 26 (iOS 18 and earlier) has
// getFileHandle but no createWritable, and there createSyncAccessHandle, which only a worker may call, is the way to
// write. Safari 15.2–16 returned promises from the handle's methods (an older draft of the standard), so each is awaited.
export type WriteRequest = { id: number; path: string; data: Uint8Array };
export type WriteReply = { id: number; error?: string };

type SyncHandle = {
  truncate(size: number): unknown;
  write(data: Uint8Array, opts: { at: number }): unknown;
  flush(): unknown;
  close(): unknown;
};

self.onmessage = async (e: MessageEvent<WriteRequest>) => {
  const { id, path, data } = e.data;
  try {
    let dir = await navigator.storage.getDirectory();
    const parts = path.split('/');
    for (const p of parts.slice(0, -1)) dir = await dir.getDirectoryHandle(p, { create: true });
    const file = await dir.getFileHandle(parts.at(-1)!, { create: true });
    const handle = await (file as unknown as { createSyncAccessHandle(): Promise<SyncHandle> }).createSyncAccessHandle();
    try {
      await handle.truncate(0);
      await handle.write(data, { at: 0 });
      await handle.flush();
    } finally {
      await handle.close();
    }
    self.postMessage({ id } satisfies WriteReply);
  } catch (err) {
    self.postMessage({
      id,
      error: err instanceof Error ? `${err.name}: ${err.message}` : String(err),
    } satisfies WriteReply);
  }
};
