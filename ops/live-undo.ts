// A send may contain several commits, including an ordinary edit beside an undo. Keep the reversal's
// actual fields and the revision the copy had when it made them, independently of origin (attribution
// can be absent or combined, and a retry has no new commits). Only indexes travel to the room.
import { isBytes, same, type Change, type FromRoom } from '../core/sync-patch.ts';
import { commitPatches, commitsAfter, head, type Commit } from './history.ts';
import { undoConflict } from './live-over.ts';
import type { Flight } from './live-link.ts';
import { syncedBytes } from './sync-kinds.ts';

export type UndoState = { through: string | null; pending: { rev: number; patch: Change }[] };

function matches(a: Change, b: Change) {
  if (a.file !== b.file || !same(a.path, b.path)) return false;
  if ('order' in a) return 'order' in b && same(a.order, b.order);
  if ('del' in a) return 'del' in b;
  if (!('value' in b)) return false;
  return isBytes(b.value) ? a.value === b.value.$bytes.sha256 : same(a.value, b.value);
}

export class LiveUndo {
  private dir: string;
  private through: string | null;
  private pending: UndoState['pending'];

  constructor(dir: string, saved?: UndoState) {
    this.dir = dir;
    this.through = saved ? saved.through : (head({ dir })?.id ?? null);
    this.pending = saved?.pending ?? [];
  }

  // Remember this with the agreed files. A restart after a peer's broadcast but before our answer
  // must still use the older revision for any reversal the room did not receive.
  save(): UndoState {
    return { through: this.through, pending: this.pending };
  }

  // Under the same lock as operations, before advancing to a new revision or sending a change.
  observe(rev: number, answered: Change[] = []) {
    this.collect(rev);
    if (!answered.length || !this.pending.length) return false;
    const count = this.pending.length;
    this.pending = this.pending.filter(({ patch }) => !answered.some((c) => matches(patch, c)));
    return this.pending.length !== count;
  }

  // A full state replaces the missing acknowledgement. Only the exact send the room named
  // can tell us which reversal fields it skipped. A newer local edit still takes precedence.
  restore(rev: number, flight: Flight | undefined, m: Extract<FromRoom, { t: 'state' }>) {
    this.collect(rev);
    const lost = flight && flight.seq === m.last ? this.skippedOf(flight.changes, m.skipped) : [];
    this.observe(rev, flight?.changes);
    return lost;
  }

  // A change heard from the room: this copy's answered one (sent as overlaid here, flight as sent, which the answer's
  // `skipped` indexes name) or another copy's (sent empty). The reversals it skipped are returned by the same rule as
  // restore's, so both paths say the same undo did not take, or both leave it unsaid.
  heard(rev: number, sent: Change[], flight: Change[] = [], skipped?: number[]) {
    this.collect(rev);
    const lost = this.skippedOf(flight, skipped);
    return { reversed: this.observe(rev, sent), lost };
  }

  // The reversals among `changes` (by the room's indexes) still this copy's latest at their place: one the person has
  // since set again here no longer stands for what they want, so it is not said as an undo that did not take.
  private skippedOf(changes: Change[], skipped: number[] = []) {
    return skipped.map((i) => changes[i]).filter((c): c is Change => !!c && this.pending.some(({ patch }) => matches(patch, c)));
  }

  private collect(rev: number) {
    const dir = this.dir;
    const latest = head({ dir })?.id ?? null;
    if (latest === this.through) return;
    for (const c of commitsAfter({ dir }, this.through)) {
      if (c.synced || c.op === 'start') continue;
      for (const change of c.changes) {
        if (!c.undoes && !c.redoes && !this.pending.some(({ patch }) => patch.file === change.path)) continue;
        const file = change.path;
        const fields: Change[] = syncedBytes(file)
          ? [change.after ? { file, path: [], value: 'sha256-' + change.after } : { file, path: [], del: true }]
          : commitPatches(dir, change);
        this.pending = this.pending.filter(({ patch }) => !fields.some((f) => undoConflict(patch, f)));
        if (c.undoes || c.redoes) this.pending = this.pending.concat(fields.map((patch) => ({ rev, patch })));
      }
    }
    this.through = latest;
  }

  guard(changes: Change[], ready: string[], all: Change[]) {
    if (!this.pending.length) return;
    // An edit and its inverse can cancel before either is sent.
    this.pending = this.pending.filter(({ patch }) => !ready.includes(patch.file) || all.some((c) => matches(patch, c)));
    const indexes: number[] = [];
    let rev = Infinity;
    changes.forEach((c, i) => {
      const prior = this.pending.find(({ patch }) => matches(patch, c));
      if (prior) {
        rev = Math.min(rev, prior.rev);
        indexes.push(i);
      }
    });
    if (indexes.length) return { rev, indexes };
  }

  // A peer can have explicitly set the same value we just restored. Even with no local bytes
  // to change, history must keep this touch so the next redo cannot overwrite the peer.
  superseded(theirs: Change[], lost: Change[]): Commit['superseded'] {
    if (!this.pending.length && !lost.length) return;
    const fields = lost.concat(theirs.filter((c) => this.pending.some(({ patch }) => matches(patch, c))));
    if (fields.length) return fields.map((c) => ({ file: c.file, path: c.path, ...('order' in c ? { order: true as const } : {}) }));
  }

  ordinary(mine: Change[]) {
    return mine.filter((c) => !this.pending.some(({ patch }) => matches(patch, c)));
  }
}
