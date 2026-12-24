// Opening a composition by name from anywhere (the snack bar's 打开 after 预合成 or 嵌套为轨道合成, a quote in the
// chat): in its own kind of tab, a TSX composition's file tab or a JSON composition's, as the preview reads each.
import { untracked } from 'nsh';
import { info, openTab, type Tab } from '../store';

/** The tab composition `name` is shown in. */
export function compositionTab(name: string): Tab {
  const item = untracked(info)?.compositions.find((c) => c.name === name);
  return item && 'format' in item && item.format === 'tsx' ? { kind: 'tsx', name: `compositions/${name}.tsx` } : { kind: 'composition', name };
}
export const openComposition = (name: string) => openTab(compositionTab(name));
