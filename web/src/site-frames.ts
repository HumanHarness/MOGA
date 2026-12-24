// The frames every project of this site keeps in browser storage (out/baked/, ops/engine-baked.ts), as one cache: past
// its limit, or with storage short, the project opened longest ago gives its frames first, and in a project the frame
// used longest ago. A frame can be made again from its project, so all of them go before any media file
// (docs/decisions/frame-supply.md, D4). Read from storage itself: a project not opened in this tab keeps frames too.
import { dirFor } from './opfs-dir.ts';

const FRAME = /^[0-9a-f]{32}\.rgba\.z$/;
const KINDS = ['pages', 'engine'];
/** A frame used this recently is in use (the preview playing it, a bake that just made it). */
export const RECENT_MS = 5 * 60_000;

/** What the tab knows of the frames in storage, by their paths under the storage folder. */
export type FrameUse = {
  /** When a project (its folder's path) was last opened: text that sorts by time, '' when it never was. */
  openedAt(project: string): string;
  /** When this tab last read a frame (ms). */
  readAt(path: string): number | undefined;
  /** This tab is writing the frame. */
  busy(path: string): boolean;
  /** The frame left storage: what stands for it in memory goes too. */
  discard(path: string): void;
};
type Frame = { name: string; path: string; dir: FileSystemDirectoryHandle; size: number; at: number };

const missing = (e: unknown) => ['NotFoundError', 'TypeMismatchError'].includes((e as Error | null)?.name ?? '');

/** The project folders in storage: the start project, and those under the MOGA home. */
async function projectFolders(root: FileSystemDirectoryHandle): Promise<string[]> {
  const out = ['project'];
  for (const under of ['home/projects', 'home/.moga/projects']) {
    try {
      const { dir } = await dirFor(root, `${under}/-`, false);
      for await (const [name, h] of dir as unknown as AsyncIterable<[string, FileSystemHandle]>) if (h.kind === 'directory') out.push(`${under}/${name}`);
    } catch (e) {
      if (!missing(e)) throw e;
    }
  }
  return out;
}

/** A project's frames, the one used longest ago first. */
async function framesOf(root: FileSystemDirectoryHandle, project: string, use: FrameUse): Promise<Frame[]> {
  const out: Frame[] = [];
  for (const kind of KINDS) {
    const prefix = `${project}/out/baked/${kind}/`;
    try {
      const { dir } = await dirFor(root, `${prefix}-`, false);
      for await (const [name, h] of dir as unknown as AsyncIterable<[string, FileSystemHandle]>) {
        if (h.kind !== 'file' || !FRAME.test(name)) continue;
        const file = await (h as FileSystemFileHandle).getFile();
        const path = prefix + name;
        out.push({ name, path, dir, size: file.size, at: Math.max(file.lastModified, use.readAt(path) ?? 0) });
      }
    } catch (e) {
      if (!missing(e)) throw e;
    }
  }
  return out.sort((a, b) => a.at - b.at);
}

/** Every project with frames in storage, the one opened longest ago first. */
async function* byLastOpened(root: FileSystemDirectoryHandle, use: FrameUse): AsyncGenerator<Frame[]> {
  const projects = (await projectFolders(root)).map((p) => ({ p, at: use.openedAt(p) }));
  projects.sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : 0));
  for (const { p } of projects) yield await framesOf(root, p, use);
}

/** Removes frames until `bytes` are free; the bytes freed. A frame in use stays, unless `inUse` says that what needs
 * the room is worth more than it. */
async function free(
  projects: AsyncIterable<Frame[]> | Iterable<Frame[]>,
  bytes: number,
  use: FrameUse,
  o: { recentMs: number; inUse?: boolean },
): Promise<number> {
  let freed = 0;
  const now = Date.now();
  for await (const frames of projects) {
    for (const f of frames) {
      if (freed >= bytes) return freed;
      if (use.busy(f.path) || (!o.inUse && now - f.at < o.recentMs)) continue;
      try {
        await f.dir.removeEntry(f.name);
      } catch {
        // another tab reads it, or removed it already
        continue;
      }
      freed += f.size;
      use.discard(f.path);
    }
  }
  return freed;
}

/** Makes room for a write that storage refused. `document`: what is written cannot be made again, so frames in use go
 * too once no others are left. */
export async function makeRoom(root: FileSystemDirectoryHandle, bytes: number, use: FrameUse, document: boolean): Promise<number> {
  const freed = await free(byLastOpened(root, use), bytes, use, { recentMs: RECENT_MS });
  if (freed >= bytes || !document) return freed;
  return freed + (await free(byLastOpened(root, use), bytes - freed, use, { recentMs: 0, inUse: true }));
}

/** Keeps the site's frames within `most` bytes, and frees `over` of them at least while there are any; the bytes freed. */
export async function keepFrames(root: FileSystemDirectoryHandle, most: number, over: number, use: FrameUse, recentMs = RECENT_MS): Promise<number> {
  const projects: Frame[][] = [];
  for await (const frames of byLastOpened(root, use)) projects.push(frames);
  const held = projects.flat().reduce((n, f) => n + f.size, 0);
  return free(projects, Math.max(held - most, over), use, { recentMs });
}
