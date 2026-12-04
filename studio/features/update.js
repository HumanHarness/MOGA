// Keeping the desktop Studio up to date, with NSH's own updater (nsh/updater): it reads the source `nsh.json`
// `"updater"` names, checks the manifest's signature, downloads the archive, verifies its SHA-256 and replaces the
// app, then restarts it or swaps it in on quit. The prompt is NSH's (version, notes, Skip / Later / Install, then
// progress and Install and Relaunch / Install on Quit), so the Studio only decides when to ask.
//
// - At start and every few hours: a quiet check. Nothing shows when it is up to date, offline or the version was
//   skipped; once the person chose automatic updates, it installs as the app quits.
// - 检查更新… in the app menu (macOS) and in Settings: a check the person asked for, which reports every outcome.
// The menu bar is macOS's only: on Windows a set menu becomes a bar under each window's title bar, so the Studio sets
// none there, and New Window (Ctrl+Shift+N, the palette), the edit keys and Settings' check do what its items did.
// A development run (`nsh run`) and the web target never update; shellInfo() then has no version.
import { effect, locale, platform, signal, Text, View } from 'nsh';
import { Menu } from 'nsh/desktop';
import { promptForUpdate, shellInfo } from 'nsh/updater';
import { Button } from '../ui/button';
import { t as tr } from 'nsh/i18n';
import { newWindow } from '../windows';
import { ACTIONS, keysOf, menuTakesKeys, shown, zoomAndSay } from '../shortcuts';
import { resetZoom, zoomIn, zoomOut } from '../ui/zoom';
const EVERY = 6 * 60 * 60 * 1000;
/** The installed app, or null in a development run and on the web, where nothing updates. */
export function installed() {
    const s = shellInfo();
    return s.version ? { version: s.version, build: s.build ?? null, nsh: s.nshVersion } : null;
}
const checking = signal(false);
/** A check the person asked for: NSH's prompt says what it found, "up to date" and failures included. */
export async function checkNow() {
    if (checking())
        return;
    checking.set(true);
    try {
        await promptForUpdate({ locale: locale() });
    }
    finally {
        checking.set(false);
    }
}
/** An action's keys for a menu item, or none when they are not a keystroke the menu can show. */
const keyFor = (id) => {
    const a = ACTIONS.find((x) => x.id === id);
    const k = a && keysOf(a);
    return k && shown(k) ? k : undefined;
};
/** The app menu with 检查更新… under About, the standard Edit menu, the View menu with the interface zoom, and the Window menu with New Window (a start screen
 * in a window of its own) above the standard items. */
function setMenu() {
    Menu.setApplicationMenu([
        {
            label: 'MOGA Studio',
            submenu: [
                { role: 'about' },
                { label: tr('update.check_menu'), onSelect: () => void checkNow() },
                { type: 'separator' },
                { role: 'hide' },
                { role: 'hideOthers' },
                { role: 'showAll' },
                { type: 'separator' },
                { role: 'quit' },
            ],
        },
        {
            label: tr('update.menu_edit'),
            submenu: [{ role: 'undo' }, { role: 'redo' }, { type: 'separator' }, { role: 'cut' }, { role: 'copy' }, { role: 'paste' }, { role: 'selectAll' }],
        },
        {
            // the interface zoom, with the keys Settings › Shortcuts gives it (the menu takes them while it is set)
            label: tr('update.menu_view'),
            submenu: [
                { label: tr('shortcut.ui_zoom_reset'), shortcut: keyFor('ui-zoom-reset'), onSelect: () => zoomAndSay(resetZoom) },
                { label: tr('shortcut.ui_zoom_in'), shortcut: keyFor('ui-zoom-in'), onSelect: () => zoomAndSay(zoomIn) },
                { label: tr('shortcut.ui_zoom_out'), shortcut: keyFor('ui-zoom-out'), onSelect: () => zoomAndSay(zoomOut) },
            ],
        },
        {
            label: tr('update.menu_window'),
            submenu: [
                { label: tr('update.menu_new_window'), onSelect: () => void newWindow() },
                { type: 'separator' },
                { role: 'minimize' },
                { role: 'zoom' },
                { role: 'toggleFullScreen' },
                { type: 'separator' },
                { role: 'close' },
            ],
        },
    ]);
}
/** Called once from the app: the menu item, then a quiet check now and every few hours. */
export function watchForUpdates() {
    if (!installed())
        return;
    // the menu is native: set it again when the language changes (macOS only, see above)
    if (platform.os === 'macos') {
        effect(() => setMenu());
        menuTakesKeys.set(true);
    }
    const quiet = () => void promptForUpdate({ quiet: true, locale: locale() });
    quiet();
    setInterval(quiet, EVERY);
}
/** Settings' row: which version runs, and a button to check. */
export function UpdateRow() {
    const app = installed();
    return (<View class="flex-row items-center gap-(--space-3)" testID="settings-update">
      <Text class="flex-1 text-(length:--type-body-medium) leading-(--type-body-medium-line) text-foreground">
        {app ? `MOGA Studio ${app.version}${app.build === null ? '' : ` (${app.build})`} · NSH ${app.nsh}` : tr('update.no_auto')}
      </Text>
      {app ? (<Button variant="outlined" size="sm" label={checking() ? tr('update.checking') : tr('update.check')} onPress={() => void checkNow()} disabled={checking()} testID="settings-check-update"/>) : null}
    </View>);
}
