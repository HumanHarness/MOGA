// What the room replaced whole with a change made without it (docs/decisions/sync.md#offline). The room says so itself
// (`over` on the change it publishes), whether or not the sender knew: a copy whose change was on its way while another
// set the same value cannot know, and nor can one whose answer was lost. It keeps the value it replaced in its own
// storage (Kept), so either side can put it back from any device, after a restart or on a copy that joined later.
import {
  keepable,
  mergedCurve,
  same,
  valueAt,
  type Applied,
  type Change,
  type Device,
  type Files,
  type Kept,
  type Over,
  type ToRoom,
} from '../core/sync-patch.ts';
import { followMove } from '../core/tsx-refactor.ts';

/** How many replaced values a room keeps; the oldest goes first. */
export const KEPT_MAX = 50;
/** How long a replaced value is kept (ms). */
export const KEPT_FOR = 30 * 24 * 3600 * 1000;
/** A replaced value larger than this (its JSON) is said but not kept: a whole file replaced is in the history. */
export const KEPT_BYTES = 64 * 1024;
/** At most this many replaced values, and this many bytes of them, are kept with one change: the rest are said but not
 * kept, so the change as the room logs and broadcasts it stays far under a Durable Object value's 2 MB. */
export const KEPT_PER_CHANGE = 32;
export const KEPT_CHANGE_BYTES = 256 * 1024;
/** At most this many bytes of kept values in all (the newest first), so a join's state or catch-up stays small. */
export const KEPT_TOTAL_BYTES = 1024 * 1024;
/** How far back the room looks for whose value a curve change replaced when the change names no base. */
const WHO_BACK = 200;

/** The kept values one change adds (put) and lets go (drop), written with it. */
export type KeptWrite = { put: Kept[]; drop: string[] };

const key = (o: { file: string; path: string[] }) => JSON.stringify([o.file, o.path]);

const size = (k: Kept) => JSON.stringify(k).length;

/** The kept values still young enough, newest last, at most KEPT_MAX of them and KEPT_TOTAL_BYTES in all. */
export function fresh(list: Kept[], now = Date.now()): Kept[] {
  const young = list
    .filter((k) => now - k.at < KEPT_FOR)
    .sort((a, b) => a.rev - b.rev || (a.id < b.id ? -1 : 1))
    .slice(-KEPT_MAX);
  let bytes = 0;
  let from = young.length;
  while (from > 0 && (bytes += size(young[from - 1]!)) <= KEPT_TOTAL_BYTES) from--;
  return young.slice(from);
}

/** The log's changes where they stand after the moves later in it, as relocate (core/tsx-refactor.ts) moves a late
 * change: a write to an element's attribute before another copy moved the element is a write at its new place, which
 * is where the room applies a change made on a base from before the move. */
export function followed(log: Applied[] | null): Applied[] | null {
  const moves = log?.filter((a) => a.moved) ?? [];
  if (!log || !moves.length) return log;
  return log.map((a) => {
    let changes = a.changes;
    for (const m of moves) if (m.rev > a.rev) changes = followMove(changes, m);
    return changes === a.changes ? a : { ...a, changes };
  });
}

/** The values a change says it sets over (sent), at the places the room applies the change: relocate keeps each
 * change's index and moves its path only (was: the changes as sent, now: as relocated). */
export function movedOver(sent: Over[], was: Change[], now: Change[]): Over[] {
  if (was.length !== now.length) return sent;
  return sent.map((o) => {
    const i = was.findIndex((c) => c.file === o.file && same(c.path, o.path));
    return i < 0 || same(was[i]!.path, now[i]!.path) ? o : { ...o, path: now[i]!.path };
  });
}

/** Whether a file's values can be judged and kept: JSON or a TSX tree on either side of the change, never bytes or text.
 * A file the change made or deleted is judged by the side that has it. */
const judgeable = (now: unknown, was: unknown) => (now !== undefined || was !== undefined) && [now, was].every((v) => v === undefined || keepable(v));

/** Whether d wrote over the value c replaces: at c's path or inside it, or the whole value of a place that holds it.
 * Reordering the items that hold it (or adding or removing one beside it) does not (as undoConflict in
 * ops/live-over.ts). */
export function wroteOver(c: { file: string; path: string[] }, d: Change): boolean {
  if (c.file !== d.file) return false;
  if (d.path.length >= c.path.length) return c.path.every((s, i) => s === d.path[i]);
  if (!d.path.every((s, i) => s === c.path[i])) return false;
  return !('order' in d) && !('merge' in d) && !('onto' in d) && !('add' in d && d.add);
}

/** The revision a change was made on, when it says (its TSX base): another copy's write after it was not seen. */
export function baseOf(m: Extract<ToRoom, { t: 'change' }>, rev: number): number | undefined {
  const r = m.tsx?.rev;
  return Number.isSafeInteger(r) && r! >= 0 && r! <= rev ? r : undefined;
}

/** Whose value at this path the change replaced: the device of the last write to it by another copy in the log. */
function writer(log: Applied[] | null, copy: string, c: { file: string; path: string[] }): Device | undefined {
  for (const a of [...(log ?? [])].reverse()) if (a.by !== copy && a.changes.some((d) => wroteOver(c, d))) return a.from?.device;
  return undefined;
}

/**
 * The values one change replaced whole that the copy had not seen, and those it says it set over (sent, its `over`).
 * priors: each change as applied and the value at its path just before; before: the files just before; logSince: the room's
 * changes after a revision (null: no longer kept); since: the revision the change was made on (none: a plain value is not
 * judged); rev: the room's revision before it; settling: the kept values this change puts back, whose base a value it
 * replaces in turn keeps.
 */
export async function replaced(
  copy: string,
  sent: Over[],
  from: Device | undefined,
  files: Files,
  priors: { c: Change; prior: unknown }[],
  before: Files,
  logSince: (rev: number) => Promise<Applied[] | null>,
  since: number | undefined,
  rev: number,
  settling: Kept[],
): Promise<{ over: Over[]; kept: Kept[] }> {
  const found = new Map<string, { file: string; path: string[]; prior: unknown; base?: unknown; device?: Device }>();
  // the room's changes after the base, read only when a value may have been replaced (and at most WHO_BACK back)
  const logs = new Map<number, Promise<Applied[] | null>>();
  const read = (n: number) =>
    n >= rev
      ? Promise.resolve([])
      : (logs.get(n) ??
        logs
          .set(
            n,
            logSince(n).then(followed, () => null),
          )
          .get(n)!);
  const back = since ?? Math.max(0, rev - WHO_BACK);
  for (const { c, prior } of priors) {
    if ('order' in c || 'merge' in c || 'onto' in c || ('add' in c && c.add)) continue;
    if (!judgeable(files[c.file], before[c.file])) continue;
    const now = valueAt(files[c.file], c.path);
    if (same(prior, now)) continue;
    if ('curve' in c) {
      // a curve says what it was made on: anything else there now was not seen, and merged unless the stretches meet
      if (same(prior, c.curve) || mergedCurve(c, prior) !== undefined) continue;
    } else if (since === undefined || !(await read(since))?.some((a) => a.by !== copy && a.changes.some((d) => wroteOver(c, d)))) continue;
    found.set(key(c), { file: c.file, path: c.path, prior, ...('curve' in c ? { base: c.curve } : {}), device: writer(await read(back), copy, c) });
  }
  for (const o of sent) {
    if (found.has(key(o))) continue;
    if (!judgeable(files[o.file], before[o.file])) continue;
    // the value just before the change at that path, as the room applied it (sent names the place after relocate,
    // movedOver): else the file before
    const at = priors.find(({ c }) => c.file === o.file && same(c.path, o.path));
    const prior = at ? at.prior : valueAt(before[o.file], o.path);
    if (same(prior, valueAt(files[o.file], o.path))) continue;
    const back = settling.find((k) => k.file === o.file && same(k.path, o.path));
    const change = priors.find(({ c }) => c.file === o.file && same(c.path, o.path) && 'curve' in c)?.c;
    const base = back?.base ?? o.base ?? (change && 'curve' in change ? change.curve : undefined);
    found.set(key(o), { file: o.file, path: o.path, prior, ...(base !== undefined ? { base } : {}), device: o.device });
  }
  // a curve's base stays with the kept value; what the room passes on says only where and whose
  const over: Over[] = sent.map((o) => ({ file: o.file, path: o.path, ...(o.device ? { device: o.device } : {}) }));
  const kept: Kept[] = [];
  let i = 0;
  let bytes = 0;
  for (const f of found.values()) {
    if (!sent.some((o) => key(o) === key(f))) over.push({ file: f.file, path: f.path, ...(f.device ? { device: f.device } : {}) });
    const k: Kept = {
      id: `${rev + 1}.${i++}`,
      file: f.file,
      path: f.path,
      ...(f.prior !== undefined ? { value: structuredClone(f.prior) } : {}),
      ...(f.base !== undefined ? { base: structuredClone(f.base) } : {}),
      rev: rev + 1,
      at: Date.now(),
      ...(f.device ? { by: f.device } : {}),
      ...(from ? { replacedBy: from } : {}),
    };
    // over a budget: said (over) but not kept; the copies told keep it in memory to put back (ops/live-over.ts back)
    const n = size(k);
    if (n > KEPT_BYTES || kept.length >= KEPT_PER_CHANGE || bytes + n > KEPT_CHANGE_BYTES) continue;
    bytes += n;
    kept.push(k);
  }
  return { over, kept };
}

/** The values a room keeps, in memory as in its storage: what a change replaced is kept in the same write as the change. */
export class RoomKept {
  private list: Kept[] = [];

  restore(list: Kept[] | undefined) {
    this.list = fresh(list ?? []);
  }

  /** What a joining copy hears (none said: none kept). */
  now(): { kept?: Kept[] } {
    const kept = fresh(this.list);
    return kept.length ? { kept } : {};
  }

  /** One change about to be numbered rev + 1: what it replaced and settles, as its message says it (fields), what the
   * store writes with it (save), and commit, called once that write is done. */
  async judge(
    copy: string,
    m: Extract<ToRoom, { t: 'change' }>,
    sent: Over[],
    from: Device | undefined,
    files: Files,
    priors: { c: Change; prior: unknown }[],
    before: Files,
    logSince: (rev: number) => Promise<Applied[] | null>,
    rev: number,
  ) {
    const settle = Array.isArray(m.settle) ? m.settle.filter((x): x is string => typeof x === 'string') : [];
    const settling = this.list.filter((k) => settle.includes(k.id));
    const told = await replaced(copy, sent, from, files, priors, before, logSince, baseOf(m, rev), rev, settling);
    const kept = fresh([...this.list.filter((k) => !settle.includes(k.id)), ...told.kept]);
    const drop = this.list.filter((k) => !kept.includes(k)).map((k) => k.id);
    return {
      fields: {
        ...(told.over.length ? { over: told.over } : {}),
        ...(told.kept.length ? { kept: told.kept } : {}),
        ...(settling.length ? { settled: settling.map((k) => k.id) } : {}),
      },
      save: told.kept.length || drop.length ? { put: told.kept.filter((k) => kept.includes(k)), drop } : undefined,
      commit: () => {
        this.list = kept;
      },
    };
  }
}

/** A Durable Object's kept values (`k:<id>`, one key each); those past KEPT_FOR are let go. */
export async function loadKept(store: { list<T>(o: { prefix: string }): Promise<Map<string, T>>; delete(keys: string[]): Promise<unknown> }) {
  const kept: Kept[] = [];
  const stale: string[] = [];
  for (const [k, v] of await store.list<Kept>({ prefix: 'k:' }))
    if (fresh([v]).length) kept.push(v);
    else stale.push(k);
  if (stale.length) await store.delete(stale);
  return kept;
}
