// Where the preview's tabs show, kept on this device (`moga.tabs`): a column down the preview's left side, or a strip
// along its header where a tab not in front shows only its icon unless every name is asked for. The tab bar's own
// button and menu and Settings › 面板 set the same values.
import { signal, Storage } from 'nsh';

export type TabsLayout = 'vertical' | 'horizontal';
export const tabsLayout = signal<TabsLayout>('vertical');
/** Horizontal tabs show every tab's name, not only the one in front's. */
export const tabNames = signal(false);

void Storage.getItem('moga.tabs')
  .then((v) => {
    if (!v) return;
    const s = JSON.parse(v) as { layout?: TabsLayout; names?: boolean };
    if (s.layout === 'vertical' || s.layout === 'horizontal') tabsLayout.set(s.layout);
    tabNames.set(s.names === true);
  })
  .catch(() => {});

export function setTabs(s: { layout?: TabsLayout; names?: boolean }) {
  if (s.layout !== undefined) tabsLayout.set(s.layout);
  if (s.names !== undefined) tabNames.set(s.names);
  void Storage.setItem('moga.tabs', JSON.stringify({ layout: tabsLayout(), names: tabNames() })).catch(() => {});
}
