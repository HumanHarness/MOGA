// Where the preview's tabs show, kept on this device (`moga.tabs`): a column down the preview's left or right side,
// as wide as the person dragged it (narrow, its tabs fold to their icons). The column's side button, a tab's right-click
// menu and Settings › 面板 set the same values. (A strip along the header is gone: a place saved as `top` reads as the
// default side. The column starts on the right; a side saved before the person ever chose one, as every save wrote it,
// reads as that default too, and only a side they picked (`chosen`) is kept.)
import { computed, signal, Storage } from 'nsh';

export type TabsPlace = 'left' | 'right';
/** The side the column starts on, and where a place no longer offered goes. */
export const DEFAULT_PLACE: TabsPlace = 'right';
export const tabsPlace = signal<TabsPlace>(DEFAULT_PLACE);
/** The column's list of the elements of the composition in front is open (folded, only its heading shows). */
export const elementsOpen = signal(true);
/** The column's list of the values an element's own tab tunes (features/params.tsx) is open. */
export const paramsOpen = signal(true);
/** Where a composition in TSX's layers, nodes and values are tuned (docs/decisions/nodes.md TB14): under the column's
 * tabs (layout A, the default), or in the properties panel, a column of its own (B; features/tsx-props.tsx). */
export const propsLayout = signal<'A' | 'B'>('A');
/** Which of its two states the properties panel shows (issue 1394): the rows (属性), or the node graph (节点图). */
export type PropsView = 'props' | 'graph';
export const propsView = signal<PropsView>('props');
/** The person picked the column's side themselves (its side button, a tab's menu, Settings), so it is kept. */
let chosen = false;

/** The column's width: where it starts, and how far it goes. */
export const TAB_WIDTH = 192;
export const TAB_MIN = 56;
export const TAB_MAX = 360;
/** Narrower than this, the column's tabs show only their icons, their names on hover. */
export const ICONS_BELOW = 128;
export const tabWidth = signal(TAB_WIDTH);
/** How much of the column's height its tabs take when the elements or values under them are open (the rest is theirs),
 * as the person dragged the line between them; never more than the tabs need (tab-column.tsx). */
export const tabsShare = signal(0.5);
/** The width a click on the handle folded the column from, which the next click opens it back to. */
let unfolded = TAB_WIDTH;
/** The column is folded to its narrowest (a click on its handle, or dragged there). */
export const folded = computed(() => tabWidth() <= TAB_MIN + 1);
/** The column's width as it is drawn, mid-drag too (tab-column.tsx), so its tabs fold to icons as it narrows. */
export const liveWidth = signal(TAB_WIDTH);
export const iconsOnly = computed(() => liveWidth() < ICONS_BELOW);

const clamp = (w: number) => Math.round(Math.max(TAB_MIN, Math.min(TAB_MAX, w)));
const save = () =>
  void Storage.setItem(
    'moga.tabs',
    JSON.stringify({
      place: tabsPlace(),
      chosen,
      width: tabWidth(),
      unfolded,
      share: tabsShare(),
      elements: elementsOpen(),
      params: paramsOpen(),
      props: propsLayout(),
      view: propsView(),
    }),
  ).catch(() => {});

void Storage.getItem('moga.tabs')
  .then((v) => {
    if (!v) return;
    const s = JSON.parse(v) as {
      place?: string;
      chosen?: boolean;
      width?: number;
      unfolded?: number;
      share?: number;
      elements?: boolean;
      params?: boolean;
      props?: string;
      view?: string;
    };
    chosen = s.chosen === true && (s.place === 'left' || s.place === 'right');
    tabsPlace.set(chosen ? (s.place as TabsPlace) : DEFAULT_PLACE);
    if (typeof s.width === 'number') tabWidth.set(clamp(s.width));
    if (typeof s.unfolded === 'number') unfolded = clamp(s.unfolded);
    if (typeof s.share === 'number') tabsShare.set(Math.max(0.1, Math.min(0.9, s.share)));
    elementsOpen.set(s.elements !== false);
    paramsOpen.set(s.params !== false);
    propsLayout.set(s.props === 'B' ? 'B' : 'A');
    // a layout from before had no state: it keeps the one its saved panels gave it (panels.tsx fold)
    if (s.view !== undefined) propsView.set(s.view === 'graph' ? 'graph' : 'props');
    // a strip along the header (`top`), or a side saved before it was chosen, is the default side from now on
    if (s.place !== undefined && s.place !== tabsPlace()) save();
  })
  .catch(() => {});

export function setTabs(s: { place?: TabsPlace; width?: number; share?: number; elements?: boolean; params?: boolean; props?: 'A' | 'B'; view?: PropsView }) {
  if (s.place !== undefined) {
    tabsPlace.set(s.place);
    chosen = true;
  }
  if (s.width !== undefined) tabWidth.set(clamp(s.width));
  if (s.share !== undefined) tabsShare.set(Math.max(0.1, Math.min(0.9, s.share)));
  if (s.elements !== undefined) elementsOpen.set(s.elements);
  if (s.params !== undefined) paramsOpen.set(s.params);
  if (s.props !== undefined) propsLayout.set(s.props);
  if (s.view !== undefined) propsView.set(s.view);
  save();
}
/** A click on the column's handle: folds the column to its narrowest, or opens a folded one back to the width it was
 * folded from (TAB_WIDTH when it was dragged narrow, or that width is the narrowest too). */
export function toggleFold() {
  if (folded()) return setTabs({ width: unfolded > TAB_MIN + 1 ? unfolded : TAB_WIDTH });
  unfolded = tabWidth();
  setTabs({ width: TAB_MIN });
}
/** The other side: where the column's side button and a tab's menu move it. */
export const otherSide = (): TabsPlace => (tabsPlace() === 'left' ? 'right' : 'left');
/** Moves the column to the preview's other side. */
export const flipTabs = () => setTabs({ place: otherSide() });
