// What a copy measures its changes from before it has agreed on a project with its room: the documents as this folder
// last had them from the cloud (opened from it, brought up to date by a pull, or saved to it for the first time), not as
// they are when the copy starts (docs/decisions/sync.md#layers, formal/system KeepBase). A command, an agent or an editor
// may have changed them in between with no app open, and taken for the cloud's, those changes gave way to the room's
// project without a word (#2977). The project's history holds each document's body under its hash.
import fs from 'node:fs';
import { branchHash } from '../core/branch-file.ts';
import type { Commit } from '../core/history.ts';
import { parseFile, type Files } from '../core/sync-patch.ts';
import { snapshotHashes } from './cloud.ts';
import { commits, hash, objectFile } from './history.ts';
import { liveFile } from './live-files.ts';
import { needsProjectFiles, syncedBytes } from './sync-kinds.ts';

/** The body a document had when nothing had changed it here: the cloud's, or what MOGA's own conversion made of it since
 * (a project in an older format is converted as it opens, which is no edit: its room may have been converted, and
 * changed, by another copy). null: there was none; undefined: it cannot be told. */
function untouched(list: Commit[], f: string, cloud: string | null): string | null | undefined {
  for (let i = list.length - 1; i >= 0; i--) {
    const c = list[i]!.changes.find((x) => x.path === f);
    if (!c) continue;
    if (c.after === cloud) return cloud;
    if (list[i]!.op === 'convert_project') return c.after;
    if (c.before === cloud) return cloud;
  }
  return cloud === null ? null : undefined;
}

/** The documents a copy starts from: as they are here (paths, read), those changed since the folder last had them from
 * the cloud as they were then. carries: whether live sync carries a file (none for a public link's view, whose owner's
 * folder may be on this computer). One whose body is not in the history stays as it is now. */
export function startingBase(dir: string, room: string, paths: string[], read: (files: string[]) => Files, carries?: (f: string) => boolean): Files {
  const base = read(paths.filter((f) => (!syncedBytes(f) || needsProjectFiles(f)) && !branchHash(f)));
  const cloud = carries && snapshotHashes(dir, room, 'taken');
  if (!cloud) return base;
  let list: Commit[] | undefined;
  for (const f of new Set([...Object.keys(base), ...Object.keys(cloud)])) {
    const abs = !syncedBytes(f) && !branchHash(f) && carries(f) && liveFile(dir, f);
    if (!abs) continue;
    const had = cloud[f]?.replace(/^sha256-/, '') ?? null;
    if ((fs.existsSync(abs) ? hash(fs.readFileSync(abs)) : null) === had) continue;
    const was = untouched((list ??= commits({ dir })), f, had);
    if (was === null) delete base[f];
    else if (was !== undefined && fs.existsSync(objectFile({ dir }, was))) base[f] = parseFile(f, fs.readFileSync(objectFile({ dir }, was), 'utf8'));
  }
  return base;
}
