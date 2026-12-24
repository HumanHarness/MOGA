// Offline edits that overwrite a newer one (docs/decisions/sync.md#offline): a copy away from the room keeps editing,
// and on its way back its change to a value is kept on top of what other copies set there meanwhile (the later change
// wins, per property). The room passes on what was overwritten, so either device can put the other's value
// back. Additions that merged with another copy's work must not offer to replace the whole collection.
import { mergeCurve, restoreCurve } from '../core/keyframe-merge.ts';
import {
  applyAll,
  isBytes,
  keepable,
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
} from '../core/sync-patch.ts';

const key = (o: { file: string; path: string[] }) => JSON.stringify([o.file, o.path]);

// A reversal must leave a newer write anywhere in the value alone. Changing an attribute of an
// element does not change the order of the elements. Adding or removing one can change that order.
export function undoConflict(a: Change, b: Change): boolean {
  if (!touches(a, b)) return false;
  // The room checks every intervening published value. A later change back to the
  // original recording cannot excuse an earlier overlap. Local unsent changes
  // still supersede the pending reversal normally.
  if ('curve' in a && 'value' in b && !('curve' in b) && a.path.length === b.path.length && !same(a.curve, b.value) && mergedCurve(a, b.value) !== undefined)
    return false;
  const [short, long] = a.path.length <= b.path.length ? [a, b] : [b, a];
  if (!('order' in short) || short.path.length === long.path.length) return true;
  return short.path.length + 1 === long.path.length && 'order' in a;
}

/** The values this copy's changes (mine) set over what another copy (theirs, from `by`) set meanwhile. */
export function overlap(mine: Change[], theirs: Change[], by: Device | undefined): Over[] {
  const out = new Map<string, Over>();
  for (const m of mine) {
    const note = (path: string[]) => {
      const base = 'curve' in m && path.length === m.path.length ? { base: m.curve } : {};
      const over = { file: m.file, path, ...(by ? { device: by } : {}), ...base };
      out.set(key(over), over);
    };
    if ('onto' in m) continue; // names and entries added side by side (core/sync-index.ts): nothing written over
    if (!('merge' in m)) {
      if (theirs.some((t) => touches(m, t) && (m.path.length !== t.path.length || !('value' in t) || mergedCurve(m, t.value) === undefined))) note(m.path);
      continue;
    }
    // Reply ids and tag membership merge. The first translation file can still replace a peer's
    // translation of the same source string. Report and restore only those keys.
    if (m.merge !== 'translations' || !('value' in m)) continue;
    const entries = m.value as Record<string, string>;
    for (const t of theirs) {
      if (t.file !== m.file) continue;
      if (t.path.length) {
        const k = t.path[0]!;
        if (Object.hasOwn(entries, k) && (!('value' in t) || t.value !== entries[k])) note([k]);
      } else if ('value' in t && t.value && typeof t.value === 'object') {
        for (const [k, v] of Object.entries(t.value)) if (Object.hasOwn(entries, k) && entries[k] !== v) note([k]);
      } else note(m.path);
    }
  }
  return [...out.values()];
}

/** Puts kept values back into these files (parsed, changed in place). A curve brings back only its own stretches: all
 * of them when they do not meet the curve's stretches since, else over those it meets. Answers the values that this
 * puts back over another's (said with the change, so the room keeps them in turn) and the files changed. */
export function putBackKept(files: Files, list: Kept[]): { over: Over[]; files: string[] } {
  const over: Over[] = [];
  const changed = new Set<string>();
  for (const k of list) {
    if (!restorable(k, files[k.file])) continue;
    const now = valueAt(files[k.file], k.path);
    let value = k.value;
    let clash = true;
    if (k.base !== undefined && 'value' in k) {
      const merged = mergeCurve(k.file, k.path, k.base, k.value, now);
      if (merged !== undefined) {
        value = merged;
        clash = false;
      } else value = restoreCurve(k.file, k.path, k.base, k.value, now) ?? k.value;
    }
    if (same(value, now)) continue;
    applyAll(files, [value === undefined ? { file: k.file, path: k.path, del: true } : { file: k.file, path: k.path, value: structuredClone(value) }]);
    changed.add(k.file);
    if (clash && now !== undefined) over.push({ file: k.file, path: k.path, ...(k.replacedBy ? { device: k.replacedBy } : {}) });
  }
  return { over, files: [...changed] };
}

/** Whether a kept value can be written back into its file as this copy has it (file: parsed; undefined: none here).
 * Only into JSON or a TSX tree, and never bytes: a media file keeps the media path's rules (sync.md#media). */
export function restorable(k: Kept, file: unknown): boolean {
  if (isBytes(k.value)) return false;
  if (file === undefined) return !k.path.length && keepable(k.value);
  return keepable(file);
}

/** A value the room keeps to put back, as live_sync_status lists it (its value left out). */
export type KeptInfo = Omit<Kept, 'value' | 'base' | 'by' | 'replacedBy'> & { by?: string; replacedBy?: string };

/** What one copy keeps of overwritten values: those its edits will overwrite (sent with the change that does), and
 * those it can put back (the other side's, or its own another copy overwrote), with how to say it. The room keeps every
 * value it replaced (hub/room-kept.ts) and says them on each join, so they outlive a restart; `back` is only for a
 * room from before, which keeps none. */
export class Overs {
  private pending = new Map<string, Over>();
  /** the values told (told), as changes that put them back, by place: a value said but not kept by the room (over its
   * budget, or a room from before) is put back from here */
  private back = new Map<string, Change>();
  private told: { n: number; by: string[]; mine: boolean } | undefined;
  /** the places told, and the room's kept values for them (found as the change that told them is applied): what a
   * restore with no id puts back, so it is exactly what the toast said */
  private toldKeys = new Set<string>();
  private toldIds = new Set<string>();
  /** what this copy's change on its way says it overwrites, in order: the room may say more */
  private sent: Over[] = [];
  /** the values the room keeps to put back, by id, as of revision `keptRev` */
  private kept = new Map<string, Kept>();
  private keptRev = -1;
  /** kept values this copy put back: said with its next change, so the room lets them go */
  private settling = new Set<string>();

  /** The room's list as a join said it (a room from before says none). */
  joined(list: Kept[] | undefined, rev: number) {
    this.kept = new Map((list ?? []).map((k) => [k.id, k]));
    this.keptRev = rev;
    for (const id of this.settling) if (!this.kept.has(id)) this.settling.delete(id);
  }

  /** A change the room applied: the values it replaced are kept, those put back let go. me: this device, to know
   * which of them were told here. */
  applied(m: Applied, me?: Device) {
    // a change heard in a catch-up the join's list already covers still says which of the list were told here
    for (const k of m.kept ?? [])
      if (this.told && me && this.toldKeys.has(key(k)) && (this.told.mine ? k.by?.id : k.replacedBy?.id) === me.id) this.toldIds.add(k.id);
    if (m.rev <= this.keptRev) return;
    this.keptRev = m.rev;
    for (const k of m.kept ?? []) this.kept.set(k.id, k);
    for (const id of m.settled ?? []) {
      this.kept.delete(id);
      this.settling.delete(id);
      this.toldIds.delete(id);
    }
  }

  /** The kept values this copy's next change puts back. */
  settle(): string[] | undefined {
    return this.settling.size ? [...this.settling] : undefined;
  }

  /** The kept values to put back: those named (any device may), or those status says: the ones told here (one way:
   * this device's values another's change replaced, or another's this device's change replaced), else, after a
   * restart or on another copy, this device's values another's change replaced. Never both ways at once: putting back
   * the other side's values as well would undo this device's own later edits. */
  pick(id: string | string[] | undefined, me: Device | undefined): Kept[] {
    const list = [...this.kept.values()].filter((k) => !this.settling.has(k.id));
    if (id !== undefined) return list.filter((k) => (Array.isArray(id) ? id.includes(k.id) : k.id === id));
    if (this.told) return list.filter((k) => this.toldIds.has(k.id));
    return list.filter((k) => !!me && k.by?.id === me.id);
  }

  /** These kept values were put back here: said no more, and let go with the next change. */
  putBack(list: Kept[]) {
    for (const k of list) this.settling.add(k.id);
    this.forget();
  }

  private forget() {
    this.told = undefined;
    this.back.clear();
    this.toldKeys.clear();
    this.toldIds.clear();
  }

  /** The values the room keeps, without the values themselves. */
  list(): KeptInfo[] {
    return [...this.kept.values()]
      .filter((k) => !this.settling.has(k.id))
      .map(({ value: _v, base: _b, by, replacedBy, ...k }) => ({
        ...k,
        ...(by ? { by: by.name } : {}),
        ...(replacedBy ? { replacedBy: replacedBy.name } : {}),
      }));
  }

  /** values noted by putting kept ones back: the person chose that, so this copy does not tell them again */
  private quiet = new Set<string>();

  /** These of this copy's values will overwrite another copy's newer ones once sent; quiet: the person chose to. */
  note(list: Over[], quiet = false) {
    for (const o of list) {
      this.pending.set(key(o), o);
      if (quiet) this.quiet.add(key(o));
      else this.quiet.delete(key(o));
    }
  }

  /** The noted values the changes about to be sent overwrite; before: the room's files as they are now, kept so the
   * other side's values can be put back. */
  take(changes: Change[], before: Files): Over[] {
    const out = [...this.pending.values()].filter((o) => changes.some((c) => touches(c, { ...o, value: null })));
    this.sent = out;
    if (!out.length) return out;
    for (const o of out) this.pending.delete(key(o));
    const told = out.filter((o) => !this.quiet.has(key(o)));
    for (const o of out) this.quiet.delete(key(o));
    if (told.length) this.keep(told, before, false);
    return out;
  }

  /** Another copy's change (from `by`) overwrote these values; those of this device's are told and kept to put back. */
  heard(over: Over[] | undefined, me: Device | undefined, by: Device | undefined, before: Files) {
    const mine = (over ?? []).filter((o) => me && o.device?.id === me.id);
    if (mine.length) this.keep(mine, before, true, by);
  }

  /** The room's answer to this copy's change: values it replaced that this copy did not know of (in flight, or its
   * answer lost) are told here too. */
  answered(over: Over[] | undefined, before: Files) {
    const sent = this.sent;
    this.sent = [];
    const said = over ?? [];
    // the room says those sent first, in order, at the places it applied the change: one it moved with its element
    // (relocate, hub/room-kept.ts movedOver) is put back at its new place, read from the files it lands on
    const moved = new Set<Over>();
    sent.forEach((was, i) => {
      const now = said[i];
      if (!now || now.file !== was.file || key(now) === key(was)) return;
      moved.add(now);
      if (!this.toldKeys.delete(key(was))) return;
      this.back.delete(key(was));
      this.place(now, before);
      this.told = { ...this.told!, n: this.toldKeys.size };
    });
    const unseen = said.filter((o) => !moved.has(o) && !sent.some((s) => key(s) === key(o)));
    if (unseen.length) this.keep(unseen, before, false);
  }

  /** One value told, kept to put back as before has it. */
  private place(o: Over, before: Files) {
    const v = valueAt(before[o.file], o.path);
    this.back.set(key(o), v === undefined ? { file: o.file, path: o.path, del: true } : { file: o.file, path: o.path, value: structuredClone(v) });
    this.toldKeys.add(key(o));
  }

  private keep(over: Over[], before: Files, mine: boolean, by?: Device) {
    // told one way after the other: only the latest is said, and put back
    const same = this.told?.mine === mine;
    if (!same) this.forget();
    for (const o of over) this.place(o, before);
    const names = [...new Set(over.map((o) => (mine ? by?.name : o.device?.name)).filter((n): n is string => !!n))];
    // counted by place, as back puts them back: told again of one place is still one value
    this.told = { n: this.toldKeys.size, by: [...new Set([...(same ? this.told!.by : []), ...names])], mine };
  }

  /** What to say: how many values, whose, and whether they were this device's (overwritten) or another's (overwrote).
   * After a restart, or on another copy of this device, the room's kept values of this device's say it: the person
   * whose work was replaced is the one who must hear of it (the other side's are listed, under kept). */
  status(me?: Device): { n: number; by: string[]; mine: boolean; ids?: string[] } | undefined {
    const ids = (list: Kept[]) => (list.length ? { ids: list.map((k) => k.id) } : {});
    if (this.told) return { ...this.told, ...ids(this.pick(undefined, me)) };
    const mine = me ? this.pick(undefined, me) : [];
    if (!mine.length) return undefined;
    const by = [...new Set(mine.map((k) => k.replacedBy?.name).filter((n): n is string => !!n))];
    return { n: mine.length, by, mine: true, ...ids(mine) };
  }

  /** The values told here, as changes that put them back (the person asked), except where a kept value does (keys);
   * forgotten, and said no more, after. */
  restore(keys: Set<string> = new Set()): Change[] {
    const back = [...this.back].filter(([k]) => !keys.has(k)).map(([, c]) => c);
    this.forget();
    return back;
  }
}
