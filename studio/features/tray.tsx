// The app without a window: the tray's icon and its menu, when it stays there and when it quits (./last-window.ts has
// the rule). On Windows the icon shows with windows open too; on Linux only without one; on a Mac the Dock's icon
// stands in for it.
import { cleanup, Notifications, platform, Storage, untracked } from 'nsh';
import { AlertDialog } from 'nsh/base';
import { Application, Tray, Window } from 'nsh/desktop';
import { t as tr } from 'nsh/i18n';
import { server, WEB } from '../api';
import { here, scopes, type Win } from '../scope';
import { iconPicture, installAppIcon } from './app-icon';
import { exporting, pct, stopExports } from './export';
import { lastWindow, type Work } from './last-window';
import { newWindow, openProject, projectOf } from '../windows';

const LOOK_MS = 2000;
const dock = platform.os === 'macos';

async function work(): Promise<Work | null> {
  try {
    const r = await fetch(`${server()}/api/serve/work`, { signal: AbortSignal.timeout(2000) });
    return r.ok ? ((await r.json()) as Work) : null;
  } catch {
    return null;
  }
}

/** Said once on this computer for each reason, by the system: there is no window to say it in. */
async function say(why: 'export' | 'work') {
  const key = `moga.tray-said.${why}`;
  if (await Storage.getItem(key).catch(() => null)) return;
  const shown = await Notifications.show({ id: 'tray', title: tr(`tray.still_${why}`), body: tr('tray.still_body') }).catch(() => false);
  if (shown) await Storage.setItem(key, '1');
}

const life = lastWindow({
  dock,
  windows: () => untracked(scopes).length,
  exports: () => untracked(exporting).length,
  work,
  stay: (on) => Application.setQuitMode(on ? 'explicit' : 'platform'),
  say: (why) => void say(why),
  ask: async () =>
    (
      await AlertDialog.show({
        title: tr('tray.quit_title'),
        description: tr('tray.quit_body'),
        actions: [
          { id: 'stay', label: tr('tray.quit_stay'), role: 'cancel' },
          { id: 'quit', label: tr('tray.quit_yes'), role: 'destructive' },
        ],
      })
    ).action === 'quit',
  quit: () => Application.quit(),
});
/** Closes a project's window; the app stays or quits with its last one. */
export const closeWindow = (s: Win) => {
  const id = s.run(() => projectOf(s));
  return life.close(
    () => !s.closed,
    () => {
      if (untracked(scopes).length <= 1) lastProject = id;
      Window.get(s.win)?.close();
    },
  );
};
/** Quits, asking first while exports would be lost with no window to show them. */
export const quitApp = () => life.quit();

/** The project of the window closed last: the one opened again. */
let lastProject = '';
/** Brings MOGA's window forward, or opens one on the project it had. */
function comeBack() {
  if (untracked(scopes).length) Window.get(here().win)?.focus();
  else if (lastProject) void openProject(lastProject).catch(() => newWindow());
  else newWindow();
}

/** The tray's icon and menu as they are now: drawn again with the app's icon (./app-icon.tsx), as what it reads changes. */
export function drawTray() {
  if (WEB || (platform.os !== 'windows' && platform.os !== 'linux')) return;
  const away = !scopes().length;
  if (!away && platform.os !== 'windows') return Tray.set(null);
  const videos = away ? exporting() : [];
  const now = videos.find((e) => e.status === 'running');
  const line = videos.length ? tr('tray.exporting', { n: videos.length, percent: now ? pct(now) : 0 }) : '';
  Tray.set({
    icon: iconPicture(),
    tooltip: line ? `MOGA · ${line}` : 'MOGA',
    onClick: comeBack,
    menu: [
      line ? { label: line, disabled: true } : null,
      { label: tr('tray.open'), onSelect: comeBack },
      line ? { label: tr('tray.stop'), onSelect: stopExports } : null,
      { type: 'separator' },
      { role: 'quit' },
    ],
  });
}

export function installTray() {
  if (WEB || !['macos', 'windows', 'linux'].includes(platform.os)) return;
  installAppIcon(drawTray);
  const timer = setInterval(() => void life.look(), LOOK_MS);
  cleanup(Application.on('reopen', comeBack));
  cleanup(() => {
    clearInterval(timer);
    Tray.set(null);
  });
}
