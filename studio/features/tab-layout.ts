// Where the preview's tabs show, kept on this device (`moga.tabs`): a column down the preview's left or right side,
// as wide as the person dragged it (narrow, its tabs fold to their icons). The column's side button, a tab's right-click
// menu and Settings › 面板 set the same values. (A strip along the header is gone: a place saved as `top` reads as the
// default side.)
import { computed, signal, Storage } from 'nsh';

export type TabsPlace = 'left' | 'right';
/** The side the column starts on, and where a place no longer offered goes. */
export const DEFAULT_PLACE: TabsPlace = 'left';
export const tabsPlace = signal<TabsPlace>(DEFAULT_PLACE);
/** The column's list of the elements of the composition in front is open (folded, only its heading shows). */
export const elementsOpen = signal(true);

/** The column's width: where it starts (and a double click on its handle goes back to), and how far it goes. */
export const TAB_WIDTH = 192;
export const TAB_MIN = 56;
export const TAB_MAX = 360;
/** Narrower than this, the column's tabs show only their icons, their names on hover. */
export const ICONS_BELOW = 128;
export const tabWidth = signal(TAB_WIDTH);
/** The column's width as it is drawn, mid-drag too (tab-column.tsx), so its tabs fold to icons as it narrows. */
export const liveWidth = signal(TAB_WIDTH);
export const iconsOnly = computed(() => liveWidth() < ICONS_BELOW);

const clamp = (w: number) => Math.round(Math.max(TAB_MIN, Math.min(TAB_MAX, w)));
const save = () => void Storage.setItem('moga.tabs', JSON.stringify({ place: tabsPlace(), width: tabWidth(), elements: elementsOpen() })).catch(() => {});

void Storage.getItem('moga.tabs')
  .then((v) => {
    if (!v) return;
    const s = JSON.parse(v) as { place?: string; width?: number; elements?: boolean };
    tabsPlace.set(s.place === 'left' || s.place === 'right' ? s.place : DEFAULT_PLACE);
    if (typeof s.width === 'number') tabWidth.set(clamp(s.width));
    elementsOpen.set(s.elements !== false);
    // a strip along the header (`top`), saved before there was only the column, is the default side from now on
    if (s.place !== undefined && s.place !== tabsPlace()) save();
  })
  .catch(() => {});

export function setTabs(s: { place?: TabsPlace; width?: number; elements?: boolean }) {
  if (s.place !== undefined) tabsPlace.set(s.place);
  if (s.width !== undefined) tabWidth.set(clamp(s.width));
  if (s.elements !== undefined) elementsOpen.set(s.elements);
  save();
}
/** The other side: where the column's side button and a tab's menu move it. */
export const otherSide = (): TabsPlace => (tabsPlace() === 'left' ? 'right' : 'left');
/** Moves the column to the preview's other side. */
export const flipTabs = () => setTabs({ place: otherSide() });
