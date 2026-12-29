// Writing a file whole to browser storage (store.ts mirrors with it).
import { dirFor, OPFS_DIR, writeFile } from './opfs-dir.ts';
import { workerWrite } from './worker-write.ts';

// How this browser writes to OPFS. createWritable where it exists (Chromium, Firefox, Safari 26+); Safari before 26
// (iOS 18 and earlier) has getFileHandle but no createWritable, so the write goes to a worker with a sync access handle
// (opfs-writer.ts). If neither works the project stays in memory for this visit: the tab still starts.
const canCreateWritable = typeof FileSystemFileHandle !== 'undefined' && 'createWritable' in FileSystemFileHandle.prototype;
// sched: exempt one file at a time, as the mirror awaits each; it holds no bytes between writes
const writeInWorker = workerWrite(() => new Worker(new URL('./opfs-writer.ts', import.meta.url), { type: 'module' }));
// Every file is replaced whole or not at all, so a tab ended mid-write (jetsam on an iPad, a crash, a reload) leaves the
// old file, never a cut one. createWritable writes to a swap file the browser puts in place on close (the standard);
// the worker writes beside the file and moves it in (opfs-writer.ts).
export async function writeOpfs(root: FileSystemDirectoryHandle, rel: string, data: Uint8Array) {
  if (canCreateWritable) {
    const { dir, name } = await dirFor(root, rel, true);
    await writeFile(dir, name, async (file) => {
      const w = await file.createWritable();
      try {
        await w.write(data as unknown as ArrayBuffer);
      } catch (err) {
        // the swap file is dropped and the file stays as it was
        await w.abort().catch(() => {});
        throw err;
      }
      await w.close();
    });
    return;
  }
  await writeInWorker(`${OPFS_DIR}/${rel}`, data);
}
