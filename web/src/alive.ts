// Whether the last page of this tab ended without unloading (DP9). On an iPad, WebKit ends a page that runs out of
// memory (jetsam) or whose content process crashes, and the tab loads again from the start: the person sees the
// launch splash again, as if the app had restarted, and nothing says why. Each page keeps a mark in sessionStorage
// (this tab's, kept across such a reload) while it runs, renewed every few seconds with what it was doing, and clears
// it when it unloads (pagehide). A page that starts and finds the mark still there follows one that died: it logs
// web.reload-after-crash (Settings › Diagnostics, export_logs), with how long ago the last mark was made and what it
// said.

export const KEY = 'moga.alive';
/** How often a running page renews its mark (ms). */
export const BEAT = 5000;

export type Mark = { at: number; visible: boolean; started: number; what?: string };
type Store = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

/** What the last page left: its mark when it did not unload cleanly, else null. */
export function lastPage(store: Store): Mark | null {
  try {
    const raw = store.getItem(KEY);
    if (!raw) return null;
    const m = JSON.parse(raw) as Mark;
    return typeof m?.at === 'number' ? m : null;
  } catch {
    return null;
  }
}

/** Keeps this page's mark while it runs; returns the mark the last page left, when it died. `what` says what the page
 * shows (read at each beat). */
export function keepAlive(opts: {
  store: Store;
  now?: () => number;
  visible?: () => boolean;
  what?: () => string | undefined;
  every?: (f: () => void, ms: number) => void;
  onHide?: (f: () => void) => void;
  /** Hears the page shown or hidden: the mark says at once whether it was on screen (a page killed in the background
   * is an ordinary end on a phone, one killed on screen is what a person sees). */
  onVisibility?: (f: () => void) => void;
}): Mark | null {
  const now = opts.now ?? Date.now;
  const before = lastPage(opts.store);
  const started = now();
  const beat = () => {
    try {
      opts.store.setItem(KEY, JSON.stringify({ at: now(), visible: opts.visible?.() ?? true, started, what: opts.what?.() } satisfies Mark));
    } catch {
      /* storage full or refused: no mark, nothing else breaks */
    }
  };
  beat();
  opts.onVisibility?.(beat);
  (opts.every ?? ((f, ms) => void setInterval(f, ms)))(beat, BEAT);
  // a page that unloads on purpose (a reload, closing the tab) clears its mark; one coming back from the back/forward
  // cache keeps beating
  opts.onHide?.(() => {
    try {
      opts.store.removeItem(KEY);
    } catch {
      /* nothing to clear */
    }
  });
  return before;
}

/** How the last page ended, for the log: on screen (what a person sees as the app starting over) or in the background. */
export const endedOnScreen = (m: Mark) => m.visible;
