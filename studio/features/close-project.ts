// Closing a project in every window before the start screen deletes it or takes it off the list (launch-menus.ts,
// delete_project and forget_project with close). A window works on a project while it is in it, or while its start
// screen offers the way back to it (left from it). The project the first window loads behind the start screen at
// launch, the last one opened, is in no window: nobody opened it this time.
//
// Closing: on the desktop a project's own window closes; the first window, and the window asking (it shows the start
// screen), let go of it and stay on the start screen with no project behind it, as the web version's tab does.
import { batch, Storage, untracked } from 'nsh';
import { WEB } from '../api';
import { here, scopes, type Win } from '../scope';
import { clearProject, info, launching, leftProject } from '../store';
import { closed, projectOf } from '../windows';

/** Whether window `s` works on the project it has: in it, or on the start screen it left it for. */
const working = (s: Win) => !launching.of(s)() || leftProject.of(s)();

/** The windows working on project `id`. */
export const windowsOn = (id: string) => untracked(scopes).filter((s) => projectOf(s) === id && working(s));

/** Whether a window works on the project (this one too, behind its start screen). */
export const isOpen = (id: string) => windowsOn(id).length > 0;

/** Closes project `id` in every window that has it, worked on or only loaded behind the start screen. */
export function closeWindowsOn(id: string) {
  const asking = here();
  for (const s of untracked(scopes).filter((x) => projectOf(x) === id)) {
    if (!WEB && s.win !== 'main' && s !== asking) {
      closed(s);
      continue;
    }
    s.run(() => {
      clearProject('');
      batch(() => {
        info.set(null);
        leftProject.set(false);
        launching.set(true);
      });
    });
  }
  // the first window does not come back on it next time
  void Storage.getItem('moga.project').then(
    (v) => void (v === id && Storage.removeItem('moga.project')),
    () => {},
  );
}
