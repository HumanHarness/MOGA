// Opening a composition by name from anywhere (the snack bar's 打开 after 预合成 or 嵌套为轨道合成, a quote in the
// chat): in the tab of its file.
import { openTab, type Tab } from '../store';

/** The tab composition `name` is shown in. */
export const compositionTab = (name: string): Tab => ({ kind: 'tsx', name: `compositions/${name}.tsx` });
export const openComposition = (name: string) => openTab(compositionTab(name));
