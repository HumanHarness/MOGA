// Large media files several tabs have open at once (#3066): their bytes stay in browser storage and each tab reads them
// through a handle of its own (made-in-storage.ts). One tab makes, replaces or removes such a file; the others hear of
// it, and let go of theirs when asked (let-go.ts).
import fs, { note, touched, vol } from './node/fs.ts';
import { backCold, backed, handleOf, isCold, type ColdSource } from './node/handles.ts';
import { onAsk } from './let-go.ts';
import { keepInStorage } from './made-in-storage.ts';
import { dirFor, opfs } from './opfs-dir.ts';
import { alone } from './tabs.ts';

/** A stored file read a range at a time, with no handle held open. */
export const coldReader =
  (h: FileSystemFileHandle): ColdSource =>
  async (lo, hi) =>
    new Uint8Array(await (await h.getFile()).slice(lo, hi + 1).arrayBuffer());

async function fileAt(root: FileSystemDirectoryHandle, rel: string) {
  const { dir, name } = await dirFor(root, rel, false);
  return dir.getFileHandle(name);
}

/** A stored file's bytes, or null when it is not there. */
export async function bytesOf(root: FileSystemDirectoryHandle, rel: string): Promise<Uint8Array | null> {
  try {
    return new Uint8Array(await (await (await fileAt(root, rel)).getFile()).arrayBuffer());
  } catch {
    return null;
  }
}

type Tab = {
  ROOT: string;
  pendingChange(abs: string): boolean;
  taken(run: () => void): void;
  intoMemory(want: Map<string, { expect: undefined; data: Uint8Array | null }>): Promise<void>;
};

export function shareStored({ ROOT, pendingChange, taken, intoMemory }: Tab) {
  const relOf = (abs: string) => abs.slice(ROOT.length + 1);

  /** Reads a large media file as storage has it now, its bytes left there: another tab wrote it, or this one let it go
   * for another. False when it is not one to leave in storage, or not there. */
  async function takeStored(root: FileSystemDirectoryHandle, abs: string): Promise<boolean> {
    try {
      const h = await fileAt(root, relOf(abs));
      const file = await h.getFile();
      const st = fs.statSync(abs, { throwIfNoEntry: false });
      // read so already, since it was told
      if (st && handleOf(abs) && !isCold(abs) && st.size === file.size && Math.round(st.mtimeMs) === file.lastModified) return true;
      // written here meanwhile: this tab's own goes to storage at its next mirror
      if (!(await keepInStorage(abs, file, h, () => pendingChange(abs)))) return false;
    } catch {
      return false;
    }
    if (!pendingChange(abs)) {
      taken(() => note(abs));
      // in storage already: nothing for this tab's own mirror to write back
      touched.delete(abs);
    }
    return true;
  }

  // another tab has to replace or remove files this one reads through handles: let go now, read a range at a time
  // meanwhile, and taken up again as storage has them then, once that tab lets the storage lock go. The lock tells of
  // that however the other tab ended, done, refused or closed
  onAsk((asked) => {
    const mine = backed().filter((f) => (f === asked || f.startsWith(asked + '/')) && !isCold(f));
    for (const f of mine) backCold(vol, f, fs.statSync(f).size, async (lo, hi) => coldReader(await fileAt(await opfs(), relOf(f)))(lo, hi));
    if (mine.length)
      void alone(async () => {
        const root = await opfs();
        const want = new Map<string, { expect: undefined; data: Uint8Array | null }>();
        for (const f of mine) if (isCold(f) && !(await takeStored(root, f))) want.set(f, { expect: undefined, data: await bytesOf(root, relOf(f)) });
        return want;
        // not under the storage lock: an operation may hold its project's while it waits for this one
      }).then(intoMemory);
    return mine.length > 0;
  });

  return { takeStored };
}
