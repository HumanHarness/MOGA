// Offline edits that overwrite a newer one (docs/decisions/sync.md#offline): a copy away from the room keeps editing,
// and on its way back its change to a value is kept on top of what other copies set there meanwhile (the later change
// wins, per property). The room passes on what was overwritten, so either device can put the other's value
// back. Additions that merged with another copy's work must not offer to replace the whole collection.
import { mergedCurve, same, valueAt, type Change, type Device, type Files, type Over } from '../core/sync-patch.ts';

const key = (o: { file: string; path: string[] }) => JSON.stringify([o.file, o.path]);
/** One path holds the other (or they are the same value): a change to either changes what the other said. */
const within = (a: string[], b: string[]) => a.length <= b.length && a.every((s, i) => s === b[i]);
const touches = (a: Change, b: Change) => a.file === b.file && (within(a.path, b.path) || within(b.path, a.path));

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
      const over = { file: m.file, path, ...(by ? { device: by } : {}) };
      out.set(key(over), over);
    };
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

/** What one copy keeps of overwritten values: those its edits will overwrite (sent with the change that does), and
 * those it can put back (the other side's, or its own another copy overwrote), with how to say it. */
export class Overs {
  private pending = new Map<string, Over>();
  /** the values to put back, as changes, and whose they were */
  private back: Change[] = [];
  private told: { n: number; by: string[]; mine: boolean } | undefined;

  /** These of this copy's values will overwrite another copy's newer ones once sent. */
  note(list: Over[]) {
    for (const o of list) this.pending.set(key(o), o);
  }

  /** The noted values the changes about to be sent overwrite; before: the room's files as they are now, kept so the
   * other side's values can be put back. */
  take(changes: Change[], before: Files): Over[] {
    const out = [...this.pending.values()].filter((o) => changes.some((c) => touches(c, { ...o, value: null })));
    if (!out.length) return out;
    for (const o of out) this.pending.delete(key(o));
    this.keep(out, before, false);
    return out;
  }

  /** Another copy's change (from `by`) overwrote these values; those of this device's are told and kept to put back. */
  heard(over: Over[] | undefined, me: Device | undefined, by: Device | undefined, before: Files) {
    const mine = (over ?? []).filter((o) => me && o.device?.id === me.id);
    if (mine.length) this.keep(mine, before, true, by);
  }

  private keep(over: Over[], before: Files, mine: boolean, by?: Device) {
    this.back = [];
    for (const o of over) {
      const v = valueAt(before[o.file], o.path);
      this.back.push(v === undefined ? { file: o.file, path: o.path, del: true } : { file: o.file, path: o.path, value: structuredClone(v) });
    }
    const names = [...new Set(over.map((o) => (mine ? by?.name : o.device?.name)).filter((n): n is string => !!n))];
    this.told = { n: (this.told && this.told.mine === mine ? this.told.n : 0) + over.length, by: names, mine };
  }

  /** What to say: how many values, whose, and whether they were this device's (overwritten) or another's (overwrote). */
  status() {
    return this.told && { ...this.told };
  }

  /** The kept values, as changes that put them back (the person asked); forgotten, and said no more, after. */
  restore(): Change[] {
    const back = this.back;
    this.back = [];
    this.told = undefined;
    return back;
  }
}
