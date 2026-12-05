// Opening the market preview tab (market-preview.tsx draws it): one tab at most, as the compare tab is. Pressing 预览 on
// a Marketplace card or in an item's own view shows that item there: the tab is opened, or brought to the front showing
// this item now, where it was. Apart from the tab's drawing, so the cards that open it import nothing of it.
import { openTab, switchTab, tabs, type Tab } from '../store';
import { bind } from '../scope';
import { isShown, openSide } from '../panels';

export function openMarketPreview(i: NonNullable<Tab['market']>) {
  const at = tabs().findIndex((t) => t.kind === 'market');
  if (at < 0) openTab({ kind: 'market', name: 'market', market: i });
  else {
    tabs.set(tabs().map((t, j) => (j === at ? { ...t, market: i } : t)));
    switchTab(at);
  }
  if (!isShown('preview')) queueMicrotask(bind(() => openSide('preview')));
}
