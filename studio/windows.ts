// A project is a window. Each project open has a window of its own at the system's level (its own place in the Dock's
// and the taskbar's window lists), with its own tabs, conversation, layout and dialogs; its panels popped out are
// windows it owns, which stay above it and close with it. Opening a project that has a window brings that window
// forward; any other opens in a new one. The first window ("main") is the one the app starts with; it is where the
// start screen shows on launch and moves to the project chosen there.
//
// Every window works on its own scope (scope.ts); this module opens, finds and closes them, and keeps which were open
// for the next launch.
import { batch, Storage, untracked } from 'nsh';
import { Window } from 'nsh/desktop';
import proc, { run } from 'process';
import { projectId, WEB } from './api';
import { closeScope, newScope, scopes, type Win } from './scope';
import { info, launching, loadChats, loadProject, switchProject } from './store';
import { loadLayout } from './panels';
import { loadPlugins } from './features/plugins';

const KEY = 'moga.windows';
let seq = 0;

// macOS merges a new window into the first one's tab bar when the person's "Prefer tabs when opening documents" says
// so (always, or while the window is full screen, the system's default). A project is a window of its own beside the
// others, as VS Code's are, never a tab: MOGA's own preference says never (`manual`), which the system reads before
// the person's global one. NSH has no window option for it, so it is written with `defaults`, as a terminal would, in
// the domain this process reads: its bundle's id inside a .app (app.moga.studio), else the executable's name (the
// development host, nsh-macos-host). The shell's parent is this app.
const TABS_OFF = `exe=$(ps -o comm= -p $PPID)
case "$exe" in
  *.app/Contents/MacOS/*) id=$(defaults read "\${exe%%/Contents/MacOS/*}/Contents/Info" CFBundleIdentifier) ;;
  *) id=\${exe##*/} ;;
esac
[ -n "$id" ] && defaults write "$id" AppleWindowTabbingMode -string manual`;
if (!WEB && proc.platform === 'macos') void run('/bin/zsh', ['-c', TABS_OFF]).catch(() => undefined);

/** The project a window works on ('' before the first window has read which). */
export const projectOf = (s: Win) => projectId.of(s)() || info.of(s)()?.id || '';
/** The window a project is open in. */
export const windowOf = (id: string) => untracked(scopes).find((s) => projectOf(s) === id);

/** Brings a project's window forward, or opens the project in a window of its own. On the web, where there is one
 * window, the window moves to it. */
export async function openProject(id: string): Promise<Win> {
  const open = windowOf(id);
  if (open) {
    Window.get(open.win)?.focus();
    return open;
  }
  if (WEB) {
    const s = untracked(scopes)[0]!;
    await s.run(() => switchProject(id));
    return s;
  }
  const s = newScope(`project-${id}`);
  s.run(() =>
    batch(() => {
      launching.set(false);
      projectId.set(id);
    }),
  );
  remember();
  await s.run(loadLayout);
  await s.run(loadProject);
  await s.run(() => Promise.all([loadChats(), loadPlugins()]));
  return s;
}

/** A window with the start screen: a project to open in it, or a new one. */
export function newWindow(): Win | undefined {
  if (WEB) return;
  const s = newScope(`window-${++seq}`);
  s.run(() => launching.set(true));
  void s.run(loadLayout);
  return s;
}

/** A project window closed (its own close button, or the system's): its state goes, and it is not opened again. */
export function closed(s: Win) {
  closeScope(s);
  remember();
}

/** Which projects have windows besides the first, for the next launch (the first's is 'moga.project'). */
function remember() {
  const ids = untracked(scopes)
    .filter((s) => s.win !== 'main')
    .map(projectOf)
    .filter((x) => x);
  void Storage.setItem(KEY, JSON.stringify([...new Set(ids)]));
}
/** A window moved to another project (from its start screen). */
export const moved = remember;

/** Opens the windows that were open when the app last quit, behind the first. */
export async function reopenWindows() {
  if (WEB) return;
  const v = await Storage.getItem(KEY).catch(() => null);
  let ids: string[] = [];
  try {
    ids = v ? (JSON.parse(v) as string[]) : [];
  } catch {
    /* a broken entry: none */
  }
  for (const id of ids) if (!windowOf(id)) await openProject(id).catch(() => undefined);
}
