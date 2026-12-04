// Where the preview's tabs show, kept on this device (`moga.tabs`): a column down the preview's left or right side,
// as wide as the person dragged it (narrow, its tabs fold to their icons), or a strip along its header where a tab not
// in front shows only its icon unless every name is asked for. The tab bar's own menu, a tab's right-click menu and
// Settings › 面板 set the same values.
import { computed, signal, Storage } from 'nsh';

export type TabsPlace = 'left' | 'right' | 'top';
export const tabsPlace = signal<TabsPlace>('left');
export type TabsLayout = 'vertical' | 'horizontal';
export const tabsLayout = computed((): TabsLayout => (tabsPlace() === 'top' ? 'horizontal' : 'vertical'));
/** Horizontal tabs show every tab's name, not only the one in front's. */
export const tabNames = signal(false);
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

const PLACES: TabsPlace[] = ['left', 'right', 'top'];
const clamp = (w: number) => Math.round(Math.max(TAB_MIN, Math.min(TAB_MAX, w)));

void Storage.getItem('moga.tabs')
  .then((v) => {
    if (!v) return;
    const s = JSON.parse(v) as { place?: TabsPlace; names?: boolean; width?: number; elements?: boolean };
    if (s.place && PLACES.includes(s.place)) tabsPlace.set(s.place);
    tabNames.set(s.names === true);
    if (typeof s.width === 'number') tabWidth.set(clamp(s.width));
    elementsOpen.set(s.elements !== false);
  })
  .catch(() => {});

export function setTabs(s: { place?: TabsPlace; names?: boolean; width?: number; elements?: boolean }) {
  if (s.place !== undefined) tabsPlace.set(s.place);
  if (s.names !== undefined) tabNames.set(s.names);
  if (s.width !== undefined) tabWidth.set(clamp(s.width));
  if (s.elements !== undefined) elementsOpen.set(s.elements);
  void Storage.setItem('moga.tabs', JSON.stringify({ place: tabsPlace(), names: tabNames(), width: tabWidth(), elements: elementsOpen() })).catch(() => {});
}
