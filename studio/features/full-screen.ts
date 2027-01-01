// The preview over the whole screen, to only look at the film: the picture on black as large as the screen takes it,
// and a strip at its foot (play, the play bar, the clock, the volume, the way out) that goes while it plays and the
// pointer rests. Opened from the preview's header (or its key), left with Escape, the strip's button or the system's
// own way out. A press on the picture plays and pauses: nothing is picked here.
//
// The window goes full screen with it: the desktop's through its window, a browser's through the page. Where a page may
// not (an agent's built-in browser can refuse), the picture still fills the page. The preview itself is never drawn
// again: App.tsx gives the kept preview the whole window, and preview.tsx leaves out what is not the film.
import { untracked } from 'nsh';
import { Window } from 'nsh/desktop';
import { SERVED, WEB } from '../api';
import { bind, here, perScope, scoped } from '../scope';
import { stir } from './preview-zoom';

/** The window shows the preview alone, over everything. */
export const fullPreview = scoped(false);

type Screen = {
  document: {
    fullscreenElement: unknown;
    documentElement: { requestFullscreen?: () => Promise<void> };
    exitFullscreen: () => Promise<void>;
    addEventListener: (type: string, f: () => void) => void;
    removeEventListener: (type: string, f: () => void) => void;
  };
};
/** The browser's page (the app runs in a frame of it), on the web and when `moga serve` serves it. */
const page = () => (globalThis as unknown as { top?: Screen | null }).top?.document;

/** Takes the whole screen; `left` is called when the system leaves it by itself. Returns the way back. */
function takeScreen(left: () => void): () => void {
  if (WEB || SERVED) {
    const doc = page();
    if (!doc?.documentElement.requestFullscreen) return () => {};
    const changed = () => doc.fullscreenElement || left();
    doc.addEventListener('fullscreenchange', changed);
    // refused (a browser built into another app may): the picture fills the page
    void doc.documentElement.requestFullscreen().catch(() => {});
    return () => {
      doc.removeEventListener('fullscreenchange', changed);
      if (doc.fullscreenElement) void doc.exitFullscreen().catch(() => {});
    };
  }
  const window = Window.get(here().win);
  const was = window?.state()?.mode ?? 'normal';
  if (!window || was === 'fullScreen') return () => {};
  let entered = false;
  const stop = window.on('modeChange', (e) => {
    if (e.mode === 'fullScreen') entered = true;
    else if (entered) left();
  });
  window.setMode('fullScreen');
  return () => {
    stop();
    window.setMode(was);
  };
}

const screen = perScope(() => ({ back: () => {} }));
/** Whether what the preview shows is a film to watch, as the open preview says (preview.tsx). */
export const watchable = perScope(() => ({ now: (): boolean => false }));
/** Shows the preview over the whole screen, or puts the panels back. */
export function setFullPreview(on: boolean) {
  if (on === untracked(fullPreview)) return;
  fullPreview.set(on);
  if (on) {
    stir();
    screen().back = takeScreen(bind(() => setFullPreview(false)));
  } else screen().back();
}
/** Escape: out of the full screen, if it is on. */
export function leaveFullPreview(): boolean {
  if (!untracked(fullPreview)) return false;
  setFullPreview(false);
  return true;
}

/** The key: over the whole screen when the preview shows a film, and back. */
export function toggleFullPreview() {
  if (!leaveFullPreview() && watchable().now()) setFullPreview(true);
}
