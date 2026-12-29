// Large files whose bytes stay in browser storage and never sit whole in the tab's memory: a stored media file, left
// there and read through its handle (node/handles.ts), and a file made there piece by piece, as a sound's samples are
// decoded (sound-decode.ts) or a film encoded (export-file.ts).
import fs, { note, vol, written } from './node/fs.ts';
import { backWith, forget, type ByteSource } from './node/handles.ts';
import { onceLetGo } from './let-go.ts';
import { dirFor, opfs, TMP } from './opfs-dir.ts';
import { alone, remember } from './tabs.ts';

/** A media file this size or larger stays in browser storage and is read through its handle (node/handles.ts), where
 * the engine runs in a worker: the only place a handle reads synchronously, as the operations read. */
export const IN_STORAGE = 1 << 20;
// .f32: a sound's samples as the stage plays them (ops/sound-conform.ts) and with its noise taken out (ops/denoise.ts)
export const MEDIA = /\.(mp4|mov|m4v|webm|mkv|mxf|mp3|wav|m4a|aac|ogg|oga|flac|png|jpe?g|webp|gif|avif|f32)$/i;
export const canBack = () =>
  typeof document === 'undefined' && typeof FileSystemFileHandle !== 'undefined' && 'createSyncAccessHandle' in FileSystemFileHandle.prototype;
/** Opens a stored file's handle for reading, shared with other tabs where the browser can (mode read-only, Chrome 121+). */
export async function readHandle(h: FileSystemFileHandle): Promise<ByteSource | null> {
  try {
    return (await (h as unknown as { createSyncAccessHandle(o: object): Promise<ByteSource> }).createSyncAccessHandle({ mode: 'read-only' })) ?? null;
  } catch {
    return null; // another tab holds it, or this browser cannot: its bytes are read into memory
  }
}
/** Puts a stored file in memory with its stored time: what is named by it (the preview's frames) is found again after a
 * reload. */
export function hold(abs: string, data: string | Uint8Array, lastModified: number) {
  vol.mkdirSync(abs.slice(0, abs.lastIndexOf('/')) || '/', { recursive: true });
  vol.writeFileSync(abs, data);
  const t = new Date(lastModified);
  vol.utimesSync(abs, t, t);
}
/** Leaves a media file's bytes in storage: in memory it is an empty stand-in with the stored file's time. */
export async function keepInStorage(
  abs: string,
  file: { size: number; lastModified: number },
  h: FileSystemFileHandle,
  changed?: () => boolean,
): Promise<boolean> {
  if (!canBack() || file.size < IN_STORAGE || !MEDIA.test(abs)) return false;
  const src = await readHandle(h);
  if (!src) return false;
  if (changed?.()) {
    src.close();
    return true;
  }
  if (src.getSize() !== file.size) {
    src.close();
    return false;
  }
  hold(abs, '', file.lastModified);
  backWith(vol, abs, src);
  return true;
}

/** Writes at byte offsets of a file being made. */
export type Put = (bytes: Uint8Array, at: number) => void;
type SyncHandle = ByteSource & { write(b: Uint8Array, at: { at: number }): number; truncate(n: number): void; flush(): void };
/** Files made straight in browser storage and not yet seen by the mirror, which has nothing of them to write. */
export const madeThere = new Set<string>();
/** What is being made in browser storage now, a file or a film of several (whileThere), and how to stop each. */
const making = new Map<symbol, { abs: string; stop: () => void }>();
/** A folder went, a project deleted: what is being made in it stops. Its handle would keep the folder from being
 * removed from storage, and the finished file would bring a deleted project's folder back. */
export const stopIn = (dir: string) => {
  for (const m of making.values()) if (m.abs.startsWith(dir + '/')) m.stop();
};
/** Why something being made ends without its file. */
const deletedUnder = (abs: string) => new Error(`${abs.slice(abs.lastIndexOf('/') + 1)}: its folder was deleted`);
/** Runs `fn`, which makes `abs` out of several files one after another: `gone` is aborted when a folder it is in is deleted,
 * also while none of them is being made. A file begun after that would make the folder again. */
export async function whileThere<A>(abs: string, fn: (gone: AbortSignal) => Promise<A>): Promise<A> {
  const gone = new AbortController();
  const me = Symbol();
  making.set(me, { abs, stop: () => gone.abort(deletedUnder(abs)) });
  try {
    return await fn(gone.signal);
  } finally {
    making.delete(me);
  }
}
written.add((p) => {
  if (making.size && !fs.existsSync(p)) stopIn(p);
});

/** What of the tab (store.ts) a file is made for: its folder in memory, whether it has no storage this visit, and how a
 * file is put in memory and told as written. */
type Tab = { root: string; memory: boolean; put: (abs: string, data: Uint8Array) => void };

/**
 * Makes the file `abs` a piece at a time straight in browser storage, never whole in memory (an hour of a sound's
 * samples is 1.4 GB, a film can be more): `make` writes at offsets as it works the bytes out. Written beside the file
 * and moved in once whole, so a tab ended mid-way leaves no cut file (the next start drops what it left, readStart);
 * then the file in memory is an empty stand-in read through its handle, as a stored media file's. `told`: the file is
 * one the user asked for, not a cache: its last step runs inside this, told as any write is, so a job knows the file as
 * its own and says when storage holds it, and other tabs hear of it. Where there are no sync handles (the page, a
 * browser without them, a tab in memory) the pieces are put together in memory and mirrored, as any file written.
 */
export async function makeInStorage(abs: string, make: (put: Put) => Promise<void>, tab: Tab, told?: (run: () => void) => void): Promise<void> {
  let stopped = false;
  let open: SyncHandle | undefined;
  const live = () => {
    if (stopped) throw deletedUnder(abs);
  };
  const whole = (data: Uint8Array) => {
    live();
    if (told) told(() => tab.put(abs, data));
    else tab.put(abs, data);
  };
  // from its first moment: a folder deleted while its file is being opened is not made again for it
  const me = Symbol();
  making.set(me, {
    abs,
    stop: () => {
      stopped = true;
      open?.close();
    },
  });
  try {
    if (canBack() && !tab.memory) return await stored();
    const pieces: [Uint8Array, number][] = [];
    await make((b, at) => {
      live();
      pieces.push([b.slice(), at]);
    });
    const all = new Uint8Array(pieces.reduce((n, [b, at]) => Math.max(n, at + b.length), 0));
    for (const [b, at] of pieces) all.set(b, at);
    whole(all);
  } finally {
    making.delete(me);
  }

  async function stored() {
    const name = abs.slice(abs.lastIndexOf('/') + 1);
    // of its own name: another tab, or another export here, may be making the same file
    const canMove = 'move' in FileSystemFileHandle.prototype;
    const part = canMove ? `${name}.${crypto.randomUUID()}${TMP}` : name;
    // alone, as the mirror is: a deletion it is taking to storage is over before the folder is looked up, or made
    const { dir, file, h } = await alone(async () => {
      live();
      const { dir } = await dirFor(await opfs(), abs.slice(tab.root.length + 1), true);
      // written in place, storage must have no handle open on it
      if (!canMove) forget(abs);
      const file = await dir.getFileHandle(part, { create: true });
      const h = await (file as unknown as { createSyncAccessHandle(): Promise<SyncHandle> }).createSyncAccessHandle();
      open = h;
      if (stopped) h.close();
      return { dir, file, h };
    });
    try {
      live();
      h.truncate(0);
      await make((b, at) => {
        live();
        for (let done = 0; done < b.length;) done += h.write(b.subarray(done), { at: at + done });
      });
      live();
      h.flush();
      await moveIn();
    } catch (e) {
      // wherever it ended, also whole and waiting to be put in its place (#3078): nothing else looks for a part before the
      // next start
      h.close();
      await dir.removeEntry(part).catch(() => {});
      throw e;
    }

    // alone, as the mirror writes: none of its writes of this file is under way, and no tab starting now drops the part
    // between its handle closing and its move
    function moveIn() {
      return alone(async () => {
        h.close();
        live();
        if (canMove) {
          // a file is not moved onto one a handle holds open
          forget(abs);
          try {
            await onceLetGo(abs, () => (file as unknown as { move(name: string): Promise<void> }).move(name));
          } catch {
            // another tab reads the file there and did not let go: in memory, for the mirror to write once it does
            const data = new Uint8Array(await (await file.getFile()).arrayBuffer());
            await dir.removeEntry(part).catch(() => {});
            return whole(data);
          }
        }
        const at = await dir.getFileHandle(name);
        const stored = await at.getFile();
        const kept = await keepInStorage(abs, stored, at, () => stopped);
        live();
        if (kept) {
          if (told)
            told(() => {
              madeThere.add(abs);
              note(abs);
            });
          return;
        }
        // too small to leave in storage, or no handle to read it through: in memory, and already stored
        const data = new Uint8Array(await stored.arrayBuffer());
        if (told) return whole(data);
        live();
        vol.mkdirSync(abs.slice(0, abs.lastIndexOf('/')) || '/', { recursive: true });
        vol.writeFileSync(abs, data);
        remember(abs, data);
      });
    }
  }
}
