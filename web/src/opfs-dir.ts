// Paths in the tab's browser storage folder (OPFS): the folder a path is in, removing a path, and every file under a
// folder. store.ts mirrors the project through these.

export async function dirFor(root: FileSystemDirectoryHandle, rel: string, create: boolean) {
  let d = root;
  const parts = rel.split('/');
  for (const p of parts.slice(0, -1)) d = await d.getDirectoryHandle(p, { create });
  return { dir: d, name: parts.at(-1)! };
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

export async function* walk(d: FileSystemDirectoryHandle, prefix = ''): AsyncGenerator<[string, File, FileSystemFileHandle]> {
  for await (const [name, h] of d as unknown as AsyncIterable<[string, FileSystemHandle]>) {
    if (h.kind === 'directory') yield* walk(h as FileSystemDirectoryHandle, `${prefix}${name}/`);
    else yield [`${prefix}${name}`, await (h as FileSystemFileHandle).getFile(), h as FileSystemFileHandle];
  }
}
