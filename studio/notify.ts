// System notifications: when something a person waits for ends while MOGA is not in front (another app or window has
// the focus, the window is minimised, the browser tab is hidden), the system says so: macOS's Notification Center,
// a Windows toast, the Linux desktop's notification daemon, the browser's Notification on the web. What a person waits
// for comes in kinds (`KINDS`): an export finished or failed, an agent reply that took a while finished or stopped on an
// error, and the agent asking before it does something. While MOGA is in front nothing is shown here: the Studio
// already shows the result where the person is looking.
//
// Settings › Notifications holds one switch for all of them (on by default) and one per kind (all on by default), kept
// on this device as `moga.notify`. The system's permission is asked the first time it matters: when a person turns
// notifications on, starts an export or sends a message, so the prompt comes right after something they did.
import { lifecycle, Notifications, signal, Storage, untracked } from 'nsh';
import { scopes } from './scope';

export type Permission = 'default' | 'granted' | 'denied' | 'unavailable';
export const KINDS = ['exportDone', 'exportFailed', 'replyDone', 'replyFailed', 'agentAsks'] as const;
export type Kind = (typeof KINDS)[number];

/** A reply the agent took at least this long over is worth a notification once it is done. */
export const LONG_TURN_MS = 30_000;

/** Whether MOGA shows system notifications at all. */
export const notifyOn = signal(true);
/** Kinds the person turned off (every kind is on unless named here). */
export const kindsOff = signal<Kind[]>([]);
export const kindOn = (k: Kind) => notifyOn() && !kindsOff().includes(k);

void Storage.getItem('moga.notify')
  .then((v) => {
    if (!v) return;
    // the first version stored `on` / `off`
    if (v === 'on' || v === 'off') return notifyOn.set(v === 'on');
    const s = JSON.parse(v) as { on?: boolean; off?: string[] };
    notifyOn.set(s.on !== false);
    kindsOff.set((s.off ?? []).filter((k): k is Kind => (KINDS as readonly string[]).includes(k)));
  })
  .catch(() => {});
const save = () => void Storage.setItem('moga.notify', JSON.stringify({ on: notifyOn(), off: kindsOff() }));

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
  save();
  if (on) void askPermission();
}
export function setKind(k: Kind, on: boolean) {
  kindsOff.update((off) => (on ? off.filter((x) => x !== k) : [...off.filter((x) => x !== k), k]));
  save();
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

/** Shows one notification of a kind, if that kind is on, the system allows it and MOGA is not in front. The same `id`
 * replaces the one shown before it. Resolves with whether one was shown. */
export async function notify(kind: Kind, n: { id: string; title: string; body: string }): Promise<boolean> {
  if (!kindOn(kind) || (lifecycle() === 'active' && untracked(scopes).length)) return false;
  return show(n);
}

/** Settings' test: shows one now, in front or not, asking for the permission first if it was never asked. */
export async function notifyTest(n: { title: string; body: string }): Promise<boolean> {
  if (permission() === 'default') {
    try {
      permission.set((await Notifications.requestPermission()) as Permission);
    } catch {
      permission.set('unavailable');
    }
  }
  return show({ id: 'test', ...n });
}

async function show(n: { id: string; title: string; body: string }) {
  try {
    const p = (await Notifications.permission()) as Permission;
    permission.set(p);
    if (p !== 'granted') return false;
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
