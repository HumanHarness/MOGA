import { perScope } from '../scope';
import type { Selection, Tab } from '../store';

// each tab keeps where its playhead was and what was selected in it
export const views = perScope(() => new Map<string, { playhead: number; selection: Selection | null }>());
export const keyOf = (t: Tab) => `${t.kind}:${t.name}`;
export function moveTabView(from: Tab, to: Tab) {
  const saved = views().get(keyOf(from));
  if (saved) {
    views().delete(keyOf(from));
    views().set(keyOf(to), saved);
  }
}
