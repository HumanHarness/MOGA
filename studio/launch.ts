// Whether the first window opens on the start screen (store.ts launching). It does on every launch, unless
// `moga.launcher` is `off` (as the tests set it). On the web a reload is not a launch: a tab that was in a project comes
// back in it (App.tsx start reopens the one kept in `moga.project`), past the start screen, while a new tab starts there
// as ever. The tab's own session storage keeps which it was.
import { effect, Storage } from 'nsh';
import { WEB } from './api';
import { here } from './scope';
import { launching } from './store';

const IN_PROJECT = 'moga.inProject';
type Session = { getItem(k: string): string | null; setItem(k: string, v: string): void };
const tab = (): Session | null => {
  try {
    return WEB ? ((globalThis as { sessionStorage?: Session }).sessionStorage ?? null) : null;
  } catch {
    return null;
  }
};

// the first window's: a project window opened later starts on its project
const first = here();
void Storage.getItem('moga.launcher')
  .catch(() => null)
  .then((v) => launching.of(first).set(v !== 'off' && tab()?.getItem(IN_PROJECT) !== '1'));
effect(() => {
  const on = launching.of(first)();
  if (on === null) return;
  try {
    tab()?.setItem(IN_PROJECT, on ? '0' : '1');
  } catch {
    /* no storage: every load starts on the start screen */
  }
});
