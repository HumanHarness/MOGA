// System notifications: when something a person waits for ends while MOGA is not in front (another app or window has
// the focus, the window is minimised, the browser tab is hidden), the system says so: macOS's Notification Center,
// a Windows toast, the Linux desktop's notification daemon, the browser's Notification on the web. What a person waits
// for is an export (each one that fails, and the queue once it is done) and an agent reply that took a while. While
// MOGA is in front nothing is shown here: the Studio already shows the result where the person is looking.
//
// On by default; Settings › General turns it off (`moga.notify` in the app's storage, on this device). The system's
// permission is asked the first time it matters: when a person turns notifications on, starts an export or sends a
// message, so the prompt comes right after something they did.
import { lifecycle, Notifications, signal, Storage } from 'nsh';

export type Permission = 'default' | 'granted' | 'denied' | 'unavailable';

/** A reply the agent took at least this long over is worth a notification once it is done. */
export const LONG_TURN_MS = 30_000;

/** Whether MOGA shows system notifications (Settings › General). */
export const notifyOn = signal(true);
void Storage.getItem('moga.notify')
  .then((v) => v === 'off' && notifyOn.set(false))
  .catch(() => {});

/** What the system allows MOGA, as last read: `denied` only the system's settings change; `unavailable` where this
 * build or platform has no notifications (`nsh run`'s unbundled macOS host, a terminal). */
export const permission = signal<Permission>('default');
const readPermission = () =>
  Notifications.permission().then(
    (p) => permission.set(p as Permission),
    () => permission.set('unavailable'),
  );
void readPermission();

export function setNotify(on: boolean) {
  notifyOn.set(on);
  void Storage.setItem('moga.notify', on ? 'on' : 'off');
  if (on) void askPermission();
}

/** Asks the system once, while notifications are on; call it right after the person did something (a press), as the
 * web and macOS want the prompt to follow an action. */
export async function askPermission() {
  if (!notifyOn() || permission() !== 'default') return;
  try {
    permission.set((await Notifications.requestPermission()) as Permission);
  } catch {
    permission.set('unavailable');
  }
}

/** Shows one notification, if notifications are on, the system allows them and MOGA is not in front. The same `id`
 * replaces the one shown before it. Resolves with whether one was shown. */
export async function notify(n: { id: string; title: string; body: string }): Promise<boolean> {
  if (!notifyOn() || lifecycle() === 'active') return false;
  try {
    if ((await Notifications.permission()) !== 'granted') return false;
    return await Notifications.show(n);
  } catch {
    return false;
  }
}

/** A line of the agent's reply for a notification's body: its first line with text, markdown marks dropped. */
export function excerpt(text: string, max = 140): string {
  const line =
    text
      .split('\n')
      .map((l) =>
        l
          .replace(/^\s*(#+|>|[-*+]|\d+\.)\s+/, '')
          .replace(/[*_`~]/g, '')
          .trim(),
      )
      .find((l) => l.length > 0) ?? '';
  return line.length > max ? `${line.slice(0, max - 1).trimEnd()}…` : line;
}
