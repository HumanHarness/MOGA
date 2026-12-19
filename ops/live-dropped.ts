// Edits made here that the room's project no longer has a place for (docs/decisions/sync.md#offline): a change to an
// element, a file or a composition another copy removed or renamed while this one was away. They cannot be applied, so
// they are counted (SyncStatus.dropped), and before the room's project is written over them each file they were made
// in is copied as it is here to .moga/dropped/<rev>/ (never synced), said in SyncStatus.aside. Without this, an edit
// made outside MOGA (an editor, git) while offline was gone for good, in no version of the history, and the count alone
// did not say what or where. What is there is said again after a restart (read from the folder), and stays until the
// person removes it: it may be the only copy of an edit, so MOGA never deletes it.
import fs from 'node:fs';
import path from 'node:path';
import { applyAll, same, type Change, type Files } from '../core/sync-patch.ts';
import { projectMove, retryMove, type Retry } from '../core/tsx-refactor.ts';
import type { LiveUndo } from './live-undo.ts';
import { liveFile } from './live-files.ts';
import { logError } from '../core/log.ts';

/** A copy's files set aside at one revision: where (relative, with /) and which. */
export type Aside = { rev: number; dir: string; files: string[] };

/** The files fewer of `made` are left in `left` in than were made there. */
function short(made: Change[], left: Change[]): string[] {
  const count = (cs: Change[]) => cs.reduce((m, c) => m.set(c.file, (m.get(c.file) ?? 0) + 1), new Map<string, number>());
  const took = count(left);
  return [...count(made)].filter(([f, n]) => (took.get(f) ?? 0) < n).map(([f]) => f);
}

export class Dropped {
  /** How many edits made here could not be applied. */
  n = 0;
  /** read from .moga/dropped/ when first needed, so a copy started again still says what an earlier run kept */
  private kept: Aside[] | null = null;
  /** the copy's folder (asked when needed: the copy sets it after its fields) */
  private dir: () => string;
  constructor(dir: () => string) {
    this.dir = dir;
  }

  /** What SyncStatus says of them. */
  status(): { dropped?: number; aside?: Aside[] } {
    const aside = this.aside();
    return { ...(this.n ? { dropped: this.n } : {}), ...(aside.length ? { aside: aside.map((a) => ({ ...a, files: [...a.files] })) } : {}) };
  }

  /** Applies this copy's edits (mine) to the files about to be written here (next); those that have no place there are
   * counted, and the files they were made in kept aside as they are on disk now, at the room's revision `rev`. */
  apply(next: Files, mine: Change[], rev: number): void {
    const applied = applyAll(next, mine);
    if (applied.length === mine.length) return;
    this.n += mine.length - applied.length;
    this.keep(short(mine, applied), rev);
  }

  /** This copy's edits (a send the room refused, measured again) at the place a move it retries puts them (retryMove);
   * those the move leaves with no place are counted and their files kept aside. */
  moved(undo: LiveUndo, base: Files, next: Files, edits: Change[], retry: Retry | undefined, rev: number): Change[] {
    const intent = retryMove(base, edits, retry);
    if (!intent || undo.ordinary(edits).length !== edits.length) return edits;
    const projected = projectMove(next, edits, intent).changes;
    // by file, not by the edit itself: the move puts a new edit in place of the one it moves, which is kept
    this.count(edits.length - projected.length, short(edits, projected), rev);
    return projected;
  }

  /** The change on its way when this copy stopped, whose fate the room no longer knows (it let go of this copy's id,
   * `forgot`): taken as landed, so it is never sent again over what other copies did since; in each file where the
   * room's project (files) is not what it would be with the change, the change is counted and the file kept aside. */
  forgotten(changes: Change[], files: Files, rev: number): void {
    const off = [...new Set(changes.map((c) => c.file))].filter((f) => {
      const probe: Files = { [f]: structuredClone(files[f]) };
      applyAll(
        probe,
        changes.filter((c) => c.file === f),
      );
      return !same(probe[f], files[f]);
    });
    this.count(changes.filter((c) => off.includes(c.file)).length, off, rev);
  }

  /** Counts edits the room dropped (its answer's `dropped`), or those with no place whose files are kept aside. */
  count(n: number, files: string[] = [], rev = 0): void {
    if (n <= 0) return;
    this.n += n;
    this.keep(files, rev);
  }

  private keep(files: string[], rev: number) {
    const rel = path.join('.moga', 'dropped', String(rev));
    const kept: string[] = [];
    for (const f of files) {
      const abs = liveFile(this.dir(), f);
      if (!abs || !fs.existsSync(abs)) continue; // removed here: nothing to keep
      const to = path.join(this.dir(), rel, f);
      fs.mkdirSync(path.dirname(to), { recursive: true });
      fs.copyFileSync(abs, to);
      kept.push(f);
    }
    if (!kept.length) return;
    const dir = rel.split(path.sep).join('/');
    const aside = this.aside();
    const was = aside.find((a) => a.dir === dir);
    if (was) was.files = [...new Set([...was.files, ...kept])];
    else aside.push({ rev, dir, files: kept });
  }

  private aside(): Aside[] {
    // a folder the person removed while the copy runs is no longer said (one stat a folder kept aside, rarely any)
    const dir = this.dir();
    this.kept = (this.kept ?? scan(dir)).filter((a) => fs.existsSync(path.join(dir, a.dir)));
    return this.kept;
  }
}

/** What earlier runs kept aside in the copy's folder: each .moga/dropped/<rev>/ and the files under it. */
function scan(dir: string): Aside[] {
  const root = path.join(dir, '.moga', 'dropped');
  const files = (rel: string): string[] =>
    fs.readdirSync(path.join(root, rel), { withFileTypes: true }).flatMap((e) => {
      const f = `${rel}/${e.name}`;
      return e.isDirectory() ? files(f) : e.isFile() ? [f.slice(f.indexOf('/') + 1)] : [];
    });
  try {
    return fs
      .readdirSync(root, { withFileTypes: true })
      .filter((e) => e.isDirectory() && /^\d+$/.test(e.name))
      .map((e) => ({ rev: Number(e.name), dir: `.moga/dropped/${e.name}`, files: files(e.name).sort() }))
      .filter((a) => a.files.length)
      .sort((a, b) => a.rev - b.rev);
  } catch (e) {
    // a stray file or a refused read there must not stop the copy's status from being said
    if ((e as NodeJS.ErrnoException).code !== 'ENOENT') logError('sync.dropped_scan', e);
    return [];
  }
}
