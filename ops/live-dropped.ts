// Edits made here that the room's project no longer has a place for (docs/decisions/sync.md#offline): a change to an
// element, a file or a composition another copy removed or renamed while this one was away. They cannot be applied, so
// they are counted (SyncStatus.dropped), and before the room's project is written over them each file they were made
// in is copied as it is here to .moga/dropped/<rev>/ (never synced), said in SyncStatus.aside. Without this, an edit
// made outside MOGA (an editor, git) while offline was gone for good, in no version of the history, and the count alone
// did not say what or where. What is there is said again after a restart (read from the folder), and stays until the
// person removes it: it may be the only copy of an edit, so MOGA never deletes it.
// An undo or redo the room skipped because another copy has written that value since is not one of these: nothing was
// lost (the value it meant to bring back is a version in the history), so it is said apart, by file and element
// (SyncStatus.undoSkipped, #2051), and nothing is kept aside for it.
import fs from 'node:fs';
import { hashFile } from './cloud.ts';
import path from 'node:path';
import { applyAll, same, type Change, type Files } from '../core/sync-patch.ts';
import { escaped, projectMove, removing, retryMove, type Removal, type Retry } from '../core/tsx-refactor.ts';
import type { LiveUndo } from './live-undo.ts';
import { checkedPath } from './branch-migrate.ts';
import { KeepFailed } from './live-keep-error.ts';
import { logError } from '../core/log.ts';
import { isTsxPath } from '../core/tsx-tree.ts';

/** A copy's files set aside at one revision: where (relative, with /) and which. */
export type Aside = { rev: number; dir: string; files: string[] };
/** An undo or redo of this copy's the room skipped, since another copy has written the value since: the file, where in
 * it (a TSX element by its path of ids after the composition's, `layer/bar`, as the timeline names it; else the JSON
 * path, `/title`; none for the whole file) and the room's revision of the answer that said so. */
export type UndoSkip = { file: string; at?: string; rev: number };
/** How many skipped undos the status names, the latest kept. */
const UNDO_SKIPS = 20;

/** Where in its file a change is (UndoSkip.at). */
function placeOf(c: Change): string | undefined {
  if (!c.path.length) return undefined;
  if (!isTsxPath(c.file)) return '/' + c.path.join('/');
  const ids: string[] = [];
  // root/#<composition>/children/#<id>/children/#<id>…: an item of an id-keyed array is `#<id>` (core/sync-patch.ts)
  for (let i = 2; c.path[0] === 'root' && c.path[i] === 'children' && c.path[i + 1]?.startsWith('#'); i += 2) ids.push(c.path[i + 1]!.slice(1));
  return ids.length ? ids.join('/') : undefined;
}

/** The files fewer of `made` are left in `left` in than were made there. */
function short(made: Change[], left: Change[]): string[] {
  const count = (cs: Change[]) => cs.reduce((m, c) => m.set(c.file, (m.get(c.file) ?? 0) + 1), new Map<string, number>());
  const took = count(left);
  return [...count(made)].filter(([f, n]) => (took.get(f) ?? 0) < n).map(([f]) => f);
}

export class Dropped {
  /** How many edits made here could not be applied. */
  n = 0;
  /** The edits of the change on its way whose files were kept aside already (under). */
  private said = new Set<string>();
  /** the latest undos and redos the room skipped, by place (UndoSkip) */
  private skips: UndoSkip[] = [];
  /** read from .moga/dropped/ when first needed, so a copy started again still says what an earlier run kept */
  private kept: Aside[] | null = null;
  /** the copy's folder (asked when needed: the copy sets it after its fields) */
  private dir: () => string;
  constructor(dir: () => string) {
    this.dir = dir;
  }

  /** What SyncStatus says of them. */
  status(): { dropped?: number; aside?: Aside[]; undoSkipped?: UndoSkip[] } {
    const aside = this.aside();
    return {
      ...(this.n ? { dropped: this.n } : {}),
      ...(aside.length ? { aside: aside.map((a) => ({ ...a, files: [...a.files] })) } : {}),
      ...(this.skips.length ? { undoSkipped: this.skips.map((u) => ({ ...u })) } : {}),
    };
  }

  /** The room's answer to this copy's change: of what it could not apply, the reversals it skipped (`skipped`) are not
   * counted, and those of them still this copy's latest at their place (lost, LiveUndo.heard) are said; the rest had no
   * place left and are counted: their files were kept aside when what they were made to went (under). A room from before names none, so all are counted. */
  answered(m: { rev: number; dropped?: number; skipped?: number[]; nowhere?: string[] }, lost: Change[]): void {
    this.undone(lost, m.rev);
    this.count((m.dropped ?? 0) - (m.skipped?.length ?? 0));
  }

  /** The room's project once this copy's change `seq` was on its way, its answer lost: when it is the room's last from
   * this copy, what the answer would have said of it (answered). */
  landed(m: { rev: number; last?: number; nowhere?: string[] }, seq: number | undefined, lost: Change[]): void {
    this.undone(lost, m.rev);
    if (seq !== undefined && seq === m.last) this.count(m.nowhere?.length ?? 0, m.nowhere, m.rev);
  }

  /** Reversals of this copy's the room skipped at revision rev (its answer, or the state that said what it skipped). */
  undone(changes: Change[], rev: number): void {
    for (const c of changes) {
      const u: UndoSkip = { file: c.file, ...(placeOf(c) !== undefined && { at: placeOf(c) }), rev };
      if (!this.skips.some((s) => s.rev === u.rev && s.file === u.file && s.at === u.at)) this.skips.push(u);
    }
    this.skips = this.skips.slice(-UNDO_SKIPS);
  }

  /** Applies the change on its way (seq, overlay) to the files about to be written here (next), as the room will: an edit
   * of it (not a reversal) with no place there any more is gone from disk with this write, before the room's
   * answer counts it, so its file is kept aside now, once. */
  under(next: Files, seq: number, undo: LiveUndo, overlay: Change[], rev: number): Files {
    const nowhere: Change[] = [];
    applyAll(next, overlay, { nowhere });
    const key = (c: Change) => [seq, c.file, ...c.path].join('/');
    const gone = undo.ordinary(nowhere).filter((c) => !this.said.has(key(c)));
    if (!gone.length) return next;
    this.keep([...new Set(gone.map((c) => c.file))], rev);
    this.said = new Set([...this.said, ...gone.map(key)].filter((k) => k.startsWith(`${seq}/`)));
    return next;
  }

  /** Applies this copy's edits (mine) to the files about to be written here (next); those that have no place there are
   * counted, and the files they were made in kept aside as they are on disk now, at the room's revision `rev`; aside:
   * those files, when an edit is in another one than it was made in (live-format.ts). */
  apply(next: Files, mine: Change[], rev: number, aside?: string[]): void {
    const applied = applyAll(next, mine);
    if (applied.length === mine.length) return;
    this.n += mine.length - applied.length;
    this.keep(aside ?? short(mine, applied), rev);
  }

  /** The elements this copy's own changes (a reversal aside) remove, as they are in these files. */
  removing(files: Files, changes: Change[], undo: LiveUndo): Removal[] {
    return removing(files, undo.ordinary(changes));
  }

  /** This copy's removals (was) of elements another copy put somewhere else since revision rev (escaped): they remove
   * nothing, and the element is back here with this write, so they are counted and their files kept aside. */
  escaped(was: Removal[], changes: Change[], files: Files, since: number, rev: number): void {
    this.back(escaped(files, was, changes, since), rev);
  }

  /** The room took this copy's change on its way (landed, where its overlay has it): an element it removes that is
   * still in the room's project (files) was moved too long ago for the room to follow (relocate), so it is back here. */
  stayed(landed: Change[], files: Files, rev: number, undo: LiveUndo): void {
    this.back(
      this.removing(files, landed, undo).map((r) => r.change),
      rev,
    );
  }

  private back(removals: Change[], rev: number): void {
    this.count(removals.length, [...new Set(removals.map((c) => c.file))], rev);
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
   * room's project (files) is not what it would be with the change, or the change has no place (what it was made to is
   * removed, or another made under its id since), the change is counted and the file kept aside. */
  forgotten(changes: Change[], files: Files, rev: number): void {
    const off = [...new Set(changes.map((c) => c.file))].filter((f) => {
      const probe: Files = { [f]: structuredClone(files[f]) };
      const nowhere: Change[] = [];
      applyAll(
        probe,
        changes.filter((c) => c.file === f),
        { nowhere },
      );
      return !!nowhere.length || !same(probe[f], files[f]);
    });
    this.count(changes.filter((c) => off.includes(c.file)).length, off, rev);
  }

  /** Counts edits the room dropped, or those with no place whose files are kept aside. */
  count(n: number, files: string[] = [], rev = 0): void {
    if (n <= 0) return;
    this.n += n;
    this.keep(files, rev);
  }

  private keep(files: string[], rev: number) {
    if (!files.length) return;
    try {
      saveAside(this.dir(), rev, files);
      this.kept = null;
    } catch (error) {
      logError('sync.dropped_save', error);
      throw new KeepFailed();
    }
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
      .filter((e) => e.isDirectory() && /^\d+(-\d+)?$/.test(e.name))
      .map((e) => ({ rev: Number(e.name.split('-')[0]), dir: `.moga/dropped/${e.name}`, files: files(e.name).sort() }))
      .filter((a) => a.files.length)
      .sort((a, b) => a.rev - b.rev || a.dir.localeCompare(b.dir, 'en', { numeric: true }));
  } catch (e) {
    // a stray file or a refused read there must not stop the copy's status from being said
    if ((e as NodeJS.ErrnoException).code !== 'ENOENT') logError('sync.dropped_scan', e);
    return [];
  }
}

// Only complete sets are visible to scan. A crash before rename leaves a hidden staging
// directory. A crash after it can repeat this revision with different bytes on disk.
function saveAside(dir: string, rev: number, files: string[]) {
  const root = checkedPath(dir, '.moga', 'dropped');
  fs.mkdirSync(root, { recursive: true });
  const earlier = fs.readdirSync(root).filter((name) => name === String(rev) || (name.startsWith(rev + '-') && /^\d+-\d+$/.test(name)));
  let staging: string | undefined;
  try {
    for (const file of new Set(files)) {
      const parts = file.split('/');
      const source = checkedPath(dir, ...parts);
      if (!fs.statSync(source, { throwIfNoEntry: false })) continue;
      const digest = hashFile(source, file, {}).sha256;
      if (
        earlier.some((name) => {
          const prior = checkedPath(root, name, ...parts);
          return fs.statSync(prior, { throwIfNoEntry: false })?.isFile() && hashFile(prior, file, {}).sha256 === digest;
        })
      )
        continue;
      staging ??= fs.mkdtempSync(path.join(root, '.writing-'));
      const to = checkedPath(staging, ...parts);
      fs.mkdirSync(path.dirname(to), { recursive: true });
      fs.copyFileSync(source, to, fs.constants.COPYFILE_EXCL);
      if (hashFile(to, file, {}).sha256 !== digest) throw Error('Incomplete local recovery copy');
      const fd = fs.openSync(to, 'r+');
      try {
        fs.fsyncSync(fd);
      } finally {
        fs.closeSync(fd);
      }
    }
    if (!staging) return;
    let target = path.join(root, String(rev));
    for (let i = 2; fs.existsSync(target); i++) target = path.join(root, rev + '-' + i);
    fs.renameSync(staging, target);
    staging = undefined;
  } finally {
    if (staging) fs.rmSync(staging, { recursive: true, force: true });
  }
}
