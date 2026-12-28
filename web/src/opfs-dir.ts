// Paths in the tab's browser storage folder (OPFS): the folder a path is in, removing a path, and every file under a
// folder. store.ts mirrors the project through these.

/** The end of a file's name while the worker writes it beside the file it replaces (opfs-writer.ts). */
export const TMP = '.moga-tmp';
/** The folder everything the tab keeps is under. */
export const OPFS_DIR = 'moga';
export async function opfs(): Promise<FileSystemDirectoryHandle> {
  const root = await navigator.storage.getDirectory();
  return root.getDirectoryHandle(OPFS_DIR, { create: true });
}

export async function dirFor(root: FileSystemDirectoryHandle, rel: string, create: boolean) {
  let d = root;
  const parts = rel.split('/');
  for (const p of parts.slice(0, -1)) d = await d.getDirectoryHandle(p, { create });
  return { dir: d, name: parts.at(-1)! };
}

/** Writes a file through `write`, given its handle. A file has to be made, empty, before it can be written: one made here
 * and then refused (no room) is removed again, so storage never holds an empty file nobody wrote, which the next mirror
 * would take for another tab's and put over the one in memory (#3096, formal/opfs/RefusedWrite.tla). */
export async function writeFile(dir: FileSystemDirectoryHandle, name: string, write: (file: FileSystemFileHandle) => Promise<void>) {
  let made = false;
  const file = await dir.getFileHandle(name).catch((err: Error) => {
    if (err.name !== 'NotFoundError') throw err;
    made = true;
    return dir.getFileHandle(name, { create: true });
  });
  try {
    await write(file);
  } catch (err) {
    if (made) await dir.removeEntry(name).catch(() => {});
    throw err;
  }
}

/** Removes a file or folder; one already gone is no error. */
export async function removeOpfs(root: FileSystemDirectoryHandle, rel: string) {
  try {
    const { dir, name } = await dirFor(root, rel, false);
    await dir.removeEntry(name, { recursive: true });
  } catch (err) {
    if ((err as Error).name !== 'NotFoundError') throw err;
  }
}

/** What storage has at `rel` and under it that is not there now, for a path that went and came back; `now` says what is
 * at a path. Its files one by one, so what is there still stays in storage throughout, and a folder or file only where
 * the other kind has taken its place. A file being written (TMP) is left to whoever writes it. */
export async function staleIn(root: FileSystemDirectoryHandle, rel: string, now: (rel: string) => 'file' | 'folder' | null): Promise<string[]> {
  const stale: string[] = [];
  const look = async (at: string, h: FileSystemHandle) => {
    const is = now(at);
    if (h.kind === 'file') {
      if (is !== 'file' && !at.endsWith(TMP)) stale.push(at);
    } else if (is === 'file') stale.push(at);
    else for await (const [name, inside] of h as unknown as AsyncIterable<[string, FileSystemHandle]>) await look(`${at}/${name}`, inside);
  };
  try {
    const { dir, name } = await dirFor(root, rel, false);
    await look(
      rel,
      await dir.getDirectoryHandle(name).catch((err: Error) => {
        if (err.name === 'TypeMismatchError') return dir.getFileHandle(name);
        throw err;
      }),
    );
  } catch (err) {
    if ((err as Error).name !== 'NotFoundError') throw err;
  }
  return stale;
}

export async function* walk(d: FileSystemDirectoryHandle, prefix = ''): AsyncGenerator<[string, File, FileSystemFileHandle]> {
  for await (const [name, h] of d as unknown as AsyncIterable<[string, FileSystemHandle]>) {
    if (h.kind === 'directory') yield* walk(h as FileSystemDirectoryHandle, `${prefix}${name}/`);
    else yield [`${prefix}${name}`, await (h as FileSystemFileHandle).getFile(), h as FileSystemFileHandle];
  }
}

/** When browser storage took the file it has, for a tab that did not say when it changed it. */
export async function storedAt(root: FileSystemDirectoryHandle, rel: string): Promise<number> {
  const { dir, name } = await dirFor(root, rel, false);
  return (await (await dir.getFileHandle(name)).getFile()).lastModified;
}
