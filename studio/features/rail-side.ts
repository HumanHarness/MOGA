// Which side of the window the Control Rail is at: left at first, right on a page for looking (incoming.ts reviewing),
// where the browser sits beside an agent's own window. Moved from the right-click menu of the rail's blank space
// (rail.tsx), kept on this computer for every window.
import { signal, Storage } from 'nsh';
import { layoutKey, reviewing } from './incoming';

export type Side = 'left' | 'right';
const KEY = layoutKey('moga.rail-side');
export const railSide = signal<Side>(reviewing ? 'right' : 'left');
void Storage.getItem(KEY)
  .then((v) => {
    if (v === 'left' || v === 'right') railSide.set(v);
  })
  .catch(() => {
    /* unreadable: the side it starts at */
  });
export function setRailSide(side: Side) {
  railSide.set(side);
  void Storage.setItem(KEY, side);
}
/** The side away from the window's edge the rail is at: where its hints and lists open. */
export const railInward = (): Side => (railSide() === 'left' ? 'right' : 'left');
