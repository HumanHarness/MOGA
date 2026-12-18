// What the room replaced whole with a change made without it (docs/decisions/sync.md#offline). The room says so itself
// (`over` on the change it publishes), whether or not the sender knew: a copy whose change was on its way while another
// set the same value cannot know, and nor can one whose answer was lost. It keeps the value it replaced in its own
// storage (Kept), so either side can put it back from any device, after a restart or on a copy that joined later.
import {
  mergedCurve,
  same,
  touches,
  valueAt,
  type Applied,
  type Change,
  type Device,
  type Files,
  type Kept,
  type Over,
  type ToRoom,
} from '../core/sync-patch.ts';

/** How many replaced values a room keeps; the oldest goes first. */
export const KEPT_MAX = 50;
/** How long a replaced value is kept (ms). */
export const KEPT_FOR = 30 * 24 * 3600 * 1000;
/** A replaced value larger than this (its JSON) is said but not kept: a whole file replaced is in the history. */
export const KEPT_BYTES = 64 * 1024;
/** How far back the room looks for whose value a curve change replaced when the change names no base. */
const WHO_BACK = 200;

/** The kept values one change adds (put) and lets go (drop), written with it. */
export type KeptWrite = { put: Kept[]; drop: string[] };

const key = (o: { file: string; path: string[] }) => JSON.stringify([o.file, o.path]);

/** The kept values still young enough, newest last, at most KEPT_MAX. */
export function fresh(list: Kept[], now = Date.now()): Kept[] {
  return list
    .filter((k) => now - k.at < KEPT_FOR)
    .sort((a, b) => a.rev - b.rev)
    .slice(-KEPT_MAX);
}

/** The revision a change was made on, when it says (its TSX base): another copy's write after it was not seen. */
export function baseOf(m: Extract<ToRoom, { t: 'change' }>, rev: number): number | undefined {
  const r = m.tsx?.rev;
  return Number.isSafeInteger(r) && r! >= 0 && r! <= rev ? r : undefined;
}

/** Whose value at this path the change replaced: the device of the last write to it by another copy in the log. */
function writer(log: Applied[] | null, copy: string, c: { file: string; path: string[] }): Device | undefined {
  for (const a of [...(log ?? [])].reverse()) if (a.by !== copy && a.changes.some((d) => touches({ ...c, value: null }, d))) return a.from?.device;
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
            logSince(n).catch(() => null),
          )
          .get(n)!);
  const back = since ?? Math.max(0, rev - WHO_BACK);
  for (const { c, prior } of priors) {
    if ('order' in c || 'merge' in c || ('add' in c && c.add)) continue;
    const now = valueAt(files[c.file], c.path);
    if (same(prior, now)) continue;
    if ('curve' in c) {
      // a curve says what it was made on: anything else there now was not seen, and merged unless the stretches meet
      if (same(prior, c.curve) || mergedCurve(c, prior) !== undefined) continue;
    } else if (since === undefined || !(await read(since))?.some((a) => a.by !== copy && a.changes.some((d) => touches(c, d)))) continue;
    found.set(key(c), { file: c.file, path: c.path, prior, ...('curve' in c ? { base: c.curve } : {}), device: writer(await read(back), copy, c) });
  }
  for (const o of sent) {
    if (found.has(key(o))) continue;
    const prior = valueAt(before[o.file], o.path);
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
    if (JSON.stringify(k).length <= KEPT_BYTES) kept.push(k);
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
