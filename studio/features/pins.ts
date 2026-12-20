// Pinned tabs, as a browser's: anything a preview tab opens (a composition, an asset, a picture, a video, a doc) can be
// pinned to the top of the tab column, where it stays, in the order the person put it, after its tab is closed. A
// pinned tab that is open shows there instead of in the list of open tabs. Kept on this device for each project
// (`moga.pins.<project>`).
import { cleanup, Storage, type ViewRef } from 'nsh';
import { projectId } from '../api';
import { here, perScope, scoped, scopeEffect } from '../scope';
import { info, tabs, type Tab } from '../store';

export type Pin = Pick<Tab, 'kind' | 'name' | 'origin'>;
export const pinKey = (t: Pin) => `${t.kind}:${t.name}`;
/** What can be pinned: whatever a tab opens on its own. */
export const pinnable = (t: Tab) => t.kind !== 'market';
export const pins = scoped<Pin[]>([]);
export const pinned = (t: Pin) => pins().some((p) => pinKey(p) === pinKey(t));

const storeKey = () => {
  const id = projectId() || info()?.id;
  return id ? `moga.pins.${id}` : '';
};
// the project's pins come in when the project does (and go when another one opens in this window)
const loaded = perScope(() => ({ key: '' }));
scopeEffect(() => {
  const key = storeKey();
  const l = loaded();
  if (key === l.key) return;
  l.key = key;
  pins.set([]);
  if (!key) return;
  const s = here();
  void Storage.getItem(key)
    .then((v) =>
      s.run(() => {
        if (l.key !== key || !v) return;
        const list = JSON.parse(v) as Pin[];
        if (Array.isArray(list)) pins.set(list.filter((p) => p && typeof p.kind === 'string' && typeof p.name === 'string'));
      }),
    )
    .catch(() => {});
});
const save = (list: Pin[]) => {
  pins.set(list);
  const key = storeKey();
  if (key) void Storage.setItem(key, JSON.stringify(list)).catch(() => {});
};

/** Pins `t` at spot `at` among the pins (the end when left out); a pin already there moves to that spot. */
export function pin(t: Tab, at?: number) {
  if (!pinnable(t)) return;
  const list = pins().filter((p) => pinKey(p) !== pinKey(t));
  list.splice(Math.max(0, Math.min(list.length, at ?? list.length)), 0, {
    kind: t.kind,
    name: t.name,
    origin: t.origin ?? (t.kind === 'tsx' ? info()?.tsxOrigins?.[t.name] : undefined),
  });
  save(list);
}
export function unpin(t: Pin) {
  save(pins().filter((p) => pinKey(p) !== pinKey(t)));
}
/** Points every pin at what `to` now calls what it opens (it was renamed), in its place; one that would duplicate a pin
 * goes. */
export function renamePins(to: (p: Pin) => Pin | null) {
  const list = pins()
    .map(to)
    .filter((p) => p !== null);
  if (list.length === pins().length && list.every((p, j) => p === pins()[j])) return;
  save(list.filter((p, j) => list.findIndex((x) => pinKey(x) === pinKey(p)) === j));
}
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
