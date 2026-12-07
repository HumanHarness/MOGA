// Whether the first window opens on the start screen (store.ts launching). It does on every launch, unless
// `moga.launcher` is `off` (as the tests set it). On the web a reload is not a launch: a tab that was in a project comes
// back in it, past the start screen, at the place its address names (features/place.ts: the project, the tab in front,
// the change looked at), while a new tab starts on the start screen as ever, unless its address names a project on
// this computer. The tab's own session storage keeps whether it was in a project; the effect below keeps that and the
// address up to date as the window moves.
import { effect, Storage } from 'nsh';
import { WEB } from './api';
import { here } from './scope';
import { launching } from './store';
import { incoming, placeNow, writeAddress } from './features/place';

const IN_PROJECT = 'moga.inProject';
type Session = { getItem(k: string): string | null; setItem(k: string, v: string): void };
const tab = (): Session | null => {
  try {
    return WEB ? ((globalThis as { sessionStorage?: Session }).sessionStorage ?? null) : null;
  } catch {
    return null;
  }
};

/** This web page is a reload of a tab that was in a project (not a link opened in a new tab). */
export const reloaded = tab()?.getItem(IN_PROJECT) === '1';

// the first window's: a project window opened later starts on its project
const first = here();
void Storage.getItem('moga.launcher')
  .catch(() => null)
  .then((v) => launching.of(first).set(v !== 'off' && !reloaded && !incoming.local));
effect(() => {
  const on = launching.of(first)();
  if (on === null) return;
  try {
    tab()?.setItem(IN_PROJECT, on ? '0' : '1');
  } catch {
    /* no storage: every load starts on the start screen */
  }
  writeAddress(first.run(placeNow));
});
