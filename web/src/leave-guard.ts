// The page's side of what is only in this tab (local-copy.ts, #2046): while a change is not in browser storage (refused
// by a full storage, not mirrored yet, or the tab runs in memory), closing or reloading the tab asks first; and the mark
// of the projects storage keeps stays in localStorage, which the engine reads at the next start to say what the browser
// cleared since. The engine (in its worker, or in this page) tells it both as they change.
import type { Heard } from './local-copy.ts';

/** Where the page keeps the mark of the projects browser storage holds. */
export const KEPT_KEY = 'moga.kept';

type Leaving = { preventDefault(): void; returnValue: unknown };

export function leaveGuard(o: {
  on: (type: 'beforeunload', f: (e: Leaving) => void) => void;
  store: { getItem(k: string): string | null; setItem(k: string, v: string): void };
}) {
  let unsaved = false;
  o.on('beforeunload', (e) => {
    if (!unsaved) return;
    // the browser's own question (it shows no text of the page's); returnValue for browsers before the standard
    e.preventDefault();
    e.returnValue = '';
  });
  return {
    /** The last visit's mark, for the engine's start. */
    kept: (): string | null => {
      try {
        return o.store.getItem(KEPT_KEY);
      } catch {
        return null;
      }
    },
    hear(h: Heard) {
      unsaved = h.unsaved;
      if (h.kept === undefined) return;
      try {
        o.store.setItem(KEPT_KEY, h.kept);
      } catch {
        // storage refused even this small mark: the next start cannot say what was cleared
      }
    },
  };
}

/** The guard for this page: its window and localStorage. */
export const pageGuard = () =>
  leaveGuard({
    on: (type, f) => addEventListener(type, f as unknown as EventListener),
    store: localStorage,
  });
