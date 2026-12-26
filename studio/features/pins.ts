// Pinned tabs, as a browser's: anything a preview tab opens (a composition, a picture, a video, a doc) can be
// pinned to the top of the tab column, where it stays, in the order the person put it, after its tab is closed. A
// pinned tab that is open shows there instead of in the list of open tabs. Kept on this device for each project
// (`moga.pins.<project>`).
import { cleanup, Storage, untracked, type ViewRef } from 'nsh';
import { t as tr } from 'nsh/i18n';
import { tellError } from '../error-notice';
import { projectId } from '../api';
import { perScope, scoped, scopeEffect, scopes } from '../scope';
import { readIdentity } from './tsx-open';
import { pinNow } from './tabs-gone';
import { keyOf } from './tab-views';
import { info, tabs, type Tab } from '../store';

export type Pin = Pick<Tab, 'kind' | 'name' | 'only' | 'origin' | 'unverifiedSince'>;
export const pinKey = (t: Pin) => keyOf(t);
/** What can be pinned: whatever a tab opens on its own. */
export const pinnable = (t: Tab) => t.kind !== 'market';
export const pins = scoped<Pin[]>([]);
export const pinned = (t: Pin) => pins().some((p) => pinKey(p) === pinKey(t));

const storeKey = () => {
  const id = projectId() || info()?.id;
  return id ? `moga.pins.${id}` : '';
};
// All windows of this project edit one ordered list. Replay actions taken during
// the first read, and serialize writes even across closing the last window.
type Change = (list: Pin[]) => Pin[];
type Shelf = { key: string; list: Pin[]; saved: Pin[]; pending: Change[] | null; unread: boolean };
const loaded = perScope((): { shelf?: Shelf } => ({}));
const loading = new Map<string, Shelf>();
const writes = new Map<string, Promise<void>>();
export const restoredPins = perScope((): { check?: () => void } => ({}));

function publish(shelf: Shelf, restore = false) {
  for (const w of untracked(scopes))
    if (loaded(w).shelf === shelf) {
      pins.of(w).set(shelf.list);
      if (restore && shelf.list.length) w.run(() => restoredPins().check?.());
    }
}
function report(shelf: Shelf, error: unknown) {
  for (const w of untracked(scopes)) if (loaded(w).shelf === shelf) w.run(() => tellError(tr('preview.pins_storage'), error));
}
function persist(shelf: Shelf) {
  const { key, list } = shelf;
  const write = (writes.get(key) ?? Promise.resolve()).then(async () => {
    try {
      await Storage.setItem(key, JSON.stringify(list));
      shelf.saved = list;
    } catch (error) {
      // A later snapshot includes this change. Only roll back the latest one.
      if (shelf.list === list) {
        shelf.list = shelf.saved;
        publish(shelf);
      }
      report(shelf, error);
    }
  });
  writes.set(key, write);
  void write.then(() => {
    if (writes.get(key) === write) writes.delete(key);
  });
}
async function restore(shelf: Shelf) {
  const { key } = shelf;
  loading.set(key, shelf);
  await writes.get(key);
  let list: Pin[] = [];
  try {
    const raw = await Storage.getItem(key);
    const parsed: unknown = raw == null ? [] : JSON.parse(raw);
    if (
      !Array.isArray(parsed) ||
      !parsed.every(
        (p) =>
          p &&
          typeof p.kind === 'string' &&
          typeof p.name === 'string' &&
          (p.only === undefined || typeof p.only === 'string') &&
          (p.origin === undefined || typeof p.origin === 'string') &&
          (p.unverifiedSince == null || typeof p.unverifiedSince === 'string'),
      )
    )
      throw new Error('Invalid pinned tabs');
    list = parsed.map(pinNow);
  } catch (error) {
    // Never write an empty baseline over preferences that we could not read.
    loading.delete(key);
    shelf.unread = true;
    shelf.pending = [];
    shelf.list = shelf.saved;
    publish(shelf);
    report(shelf, error);
    return;
  }
  shelf.saved = list;
  const changes = shelf.pending ?? [];
  shelf.pending = null;
  shelf.list = changes.reduce((before, change) => change(before), list);
  loading.delete(key);
  publish(shelf, true);
  if (changes.length) persist(shelf);
}
function connect() {
  const key = storeKey();
  const own = loaded();
  if (own.shelf?.key === key) return own.shelf;
  if (!key) {
    own.shelf = undefined;
    pins.set([]);
    return;
  }
  const shared =
    loading.get(key) ??
    untracked(scopes)
      .map((w) => loaded(w).shelf)
      .find((x) => x?.key === key);
  const shelf: Shelf = shared ?? { key, list: [], saved: [], pending: [], unread: false };
  own.shelf = shelf;
  pins.set(shelf.list);
  if (!shared) void restore(shelf);
  return shelf;
}
scopeEffect(() => {
  connect();
});
function changePins(change: Change) {
  const shelf = connect();
  if (!shelf) return pins.update(change);
  if (shelf.unread) {
    shelf.unread = false;
    void restore(shelf);
  }
  shelf.pending?.push(change);
  const next = change(shelf.list);
  if (next === shelf.list) return;
  shelf.list = next;
  publish(shelf);
  if (!shelf.pending) persist(shelf);
}

/** Pins t at spot at among the pins, moving an existing pin to that spot. */
export function pin(t: Tab, at?: number) {
  if (!pinnable(t)) return;
  const tab = t.kind === 'tsx' ? tabs().find((x) => pinKey(x) === pinKey(t)) : undefined;
  const unverifiedSince = tab ? tab.unverifiedSince : t.unverifiedSince;
  const origin = t.origin ?? tab?.origin ?? (t.kind === 'tsx' && unverifiedSince === undefined ? info()?.tsxOrigins?.[t.name] : undefined);
  const item = { kind: t.kind, name: t.name, ...(t.only ? { only: t.only } : {}), origin, unverifiedSince };
  changePins((before) => {
    const list = before.filter((p) => pinKey(p) !== pinKey(item));
    list.splice(Math.max(0, Math.min(list.length, at ?? list.length)), 0, item);
    return list;
  });
}
export function unpin(t: Pin) {
  changePins((before) => before.filter((p) => pinKey(p) !== pinKey(t)));
}
export function renamePins(to: (p: Pin) => Pin | null) {
  changePins((before) => {
    const list = before.map(to).filter((p) => p !== null);
    if (list.length === before.length && list.every((p, j) => p === before[j])) return before;
    return list.filter((p, j) => list.findIndex((x) => pinKey(x) === pinKey(p)) === j);
  });
}
readIdentity.markPins = (path, unverifiedSince) => {
  renamePins((p) => (p.kind === 'tsx' && p.name === path && !p.origin && p.unverifiedSince == null ? { ...p, unverifiedSince } : p));
};
/** The tab a pin opens, when it is open now. */
export const openIndex = (p: Pin) => tabs().findIndex((t) => pinKey(t) === pinKey(p));

/** Where a drag between the pinned grid and the open tabs measures them: the grid, each pin's cell (by its key), the
 * column's list of open tabs and each of its tabs (by its key). */
export const columnRefs = perScope(() => ({
  grid: undefined as ViewRef | undefined,
  cells: new Map<string, ViewRef>(),
  list: undefined as ViewRef | undefined,
  tabs: new Map<string, ViewRef>(),
}));
export function columnArea(key: 'grid' | 'list') {
  const refs = columnRefs();
  let mine: ViewRef | undefined;
  cleanup(() => {
    if (refs[key] === mine) refs[key] = undefined;
  });
  return (ref: ViewRef) => {
    refs[key] = mine = ref;
  };
}
// A replaced row may already have registered the same key when its predecessor unmounts.
export function columnRef(rows: Map<string, ViewRef>, key: string) {
  let mine: ViewRef | undefined;
  cleanup(() => {
    if (mine && rows.get(key) === mine) rows.delete(key);
  });
  return (r: ViewRef) => {
    mine = r;
    rows.set(key, r);
  };
}
export type Box = { x: number; y: number; w: number; h: number };
export const inside = (b: Box | null | undefined, p: { x: number; y: number }) => !!b && p.x >= b.x && p.x < b.x + b.w && p.y >= b.y && p.y < b.y + b.h;
export async function boxOf(r: ViewRef | undefined): Promise<Box | null> {
  const m = await r?.measure().catch(() => null);
  return m ? { x: m.pagePosition.x, y: m.pagePosition.y, w: m.bounds.size.width, h: m.bounds.size.height } : null;
}
/** Where something let go at `p` goes in among a grid's cells (read left to right, row by row): before the first cell
 * on a lower row, or on its row and right of `p`; the bar is drawn at that cell's left edge, or after the last one. */
export function gridSlot(cells: Box[], p: { x: number; y: number }) {
  const index = cells.filter((c) => c.y + c.h <= p.y || (p.y >= c.y && c.x + c.w / 2 < p.x)).length;
  const at = cells[index];
  const last = cells[cells.length - 1];
  const bar = at ? { x: at.x - 3, y: at.y + 4, w: 4, h: at.h - 8 } : last ? { x: last.x + last.w - 1, y: last.y + 4, w: 4, h: last.h - 8 } : null;
  return { index, bar };
}
/** The tabs down the column in the order they are drawn: the pinned ones first, then the open ones not pinned. Alt and a
 * number goes to the one at that spot (shortcuts.ts). */
export const columnTabs = (): Pin[] => [...pins(), ...tabs().filter((t) => !pinned(t))];
