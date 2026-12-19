// What the tab does when the browser emptied its folder in browser storage (OPFS) under it (#2046,
// docs/decisions/web.md#files; checked in formal/opfs/StorageTabs.tla): store.ts mirror finds it so (storage-loss.ts
// Sentinel look) and writes again what emptiedUnder returns. The store's own parts come in explicitly (EmptiedDeps).
import { vol } from './node/fs.ts';
import { backed, backWith, forget, type ByteSource } from './node/handles.ts';
import { log } from '../../core/log.ts';
import { remember } from './tabs.ts';
import type { Local } from './local-copy.ts';
import { standIns, type Seen } from './storage-loss.ts';
import { liveEvict } from '../../ops/live-sync.ts';
import { dirFor } from './opfs-dir.ts';

/** The parts of store.ts emptiedUnder works with. */
export interface EmptiedDeps {
  /** The tab's folder in memory, and its start project (store.ts ROOT, PROJECT). */
  ROOT: string;
  PROJECT: string;
  /** A baked second (store.ts BAKED): a cache, never written again. */
  BAKED: RegExp;
  local: Local;
  /** Project folders whose files are still only in storage (store.ts unloaded). */
  unloaded: Map<string, unknown>;
  projectFolder: (rel: string) => string | null;
  listFiles: (dir: string) => string[];
  readOpfs: (root: FileSystemDirectoryHandle, rel: string) => Promise<string | null>;
  readHandle: (h: FileSystemFileHandle) => Promise<ByteSource | null>;
}

/** Storage was emptied under the tab: every file memory holds, to write again (storage-loss.ts). A project whose files
 * were still only in storage (never opened in this tab) went with it, unless another tab wrote it back (its moga.json
 * is there again), and is said as lost; as this tab cannot know whether another tab still has it open and writes it
 * back later, it is said as maybe open elsewhere (maybeOpen), and taken back if one does (hear, local.found). A media
 * file whose bytes this tab read from storage (node/handles.ts) is read again where another tab wrote it back, left in
 * the cloud where its live-synced project's room has its very bytes, and else dropped from memory, so its media state
 * says it is missing (standIns). `seen`: written back by another tab (repaired), this tab's changes since they agreed
 * merge onto that tab's as any other tab's edit; started afresh by another tab or emptied, this tab's files win. */
export async function emptiedUnder(root: FileSystemDirectoryHandle, seen: Seen, deps: EmptiedDeps): Promise<string[]> {
  const { ROOT, PROJECT, BAKED, local, unloaded, projectFolder, listFiles, readOpfs } = deps;
  const gone: string[] = [];
  for (const d of unloaded.keys()) if (seen === 'emptied' || (await readOpfs(root, `${d.slice(ROOT.length + 1)}/moga.json`)) === null) gone.push(d);
  local.lose(gone.map((d) => ({ ...(local.describe?.(d) ?? { name: d.slice(d.lastIndexOf('/') + 1) }), maybeOpen: true, dir: d })));
  // not written again as a folder with only its moga.json, which would open as an empty project: gone here too, and
  // quietly (not a removal to mirror or tell: another tab may be writing it back)
  // (the start project keeps its moga.json in memory: the tab works in it, now empty)
  for (const d of gone) {
    unloaded.delete(d);
    if (d !== PROJECT) {
      forget(d);
      vol.rmSync(d, { recursive: true, force: true });
      // and nothing of it agreed, so another tab's writing it back is taken in (hear)
      remember(`${d}/moga.json`, null);
    }
  }
  const media = await standIns(
    backed().filter((f) => !BAKED.test(f)),
    {
      stored: (f) => backAgain(root, f, deps),
      cloud: (f) => {
        const folder = projectFolder(f.slice(ROOT.length + 1));
        return folder ? liveEvict(`${ROOT}/${folder}`, f.slice(ROOT.length + folder.length + 2)) : Promise.resolve(false);
      },
      drop: (f) => {
        forget(f);
        vol.rmSync(f, { force: true });
      },
    },
  );
  // a baked second is a cache, made again when the preview needs it: its stand-in goes
  for (const f of backed().filter((f) => BAKED.test(f))) {
    forget(f);
    vol.rmSync(f, { force: true });
  }
  log('warn', 'web.storage.emptied', { data: { seen, unopened: gone.length, media: media.gone.length, cloud: media.cloud.length } });
  const inStorage = new Set(backed());
  const again = listFiles(ROOT).filter((f) => !inStorage.has(f) && !BAKED.test(f));
  // emptied, storage agrees on nothing now: a file absent there is not another tab's removal (a sign-out, tabs.ts),
  // only lost; written back by another tab, what this tab agreed with it before stays the base its changes merge from
  if (seen !== 'repaired') for (const f of again) remember(f, null);
  return again;
}

/** A media file another tab wrote back to storage: read through a handle on the stored file from now on (the old
 * handle let go: its file went with the storage). False when storage does not have it. */
async function backAgain(root: FileSystemDirectoryHandle, abs: string, { ROOT, readHandle }: EmptiedDeps): Promise<boolean> {
  const { dir, name } = await dirFor(root, abs.slice(ROOT.length + 1), false);
  const h = await dir.getFileHandle(name);
  const size = (await h.getFile()).size;
  const src = size ? await readHandle(h) : null;
  if (!src) return false;
  if (src.getSize() !== size) return (src.close(), false);
  backWith(vol, abs, src);
  return true;
}
