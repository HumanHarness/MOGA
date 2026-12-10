// What the Home works from, in every window: the projects (list_projects), going into one, which projects the AI is
// at work in or has finished in since they were last opened, and the cloud project a card is bringing here.
import { effect, Notifications, signal, untracked } from 'nsh';
import { t as tr } from 'nsh/i18n';
import { rpc, op, WEB, type ChatSummary, type ProjectEntry } from '../api';
import { chat, chats, info, launching, leftProject, openChat } from '../store';
import { goTo } from './projects';
import { askLayout } from './setup';
import { here, perScope, scopeEffect, scoped, scopedComputed, scopes, type Win } from '../scope';
import { openProject, windowOf } from '../windows';
import { notify } from '../notify';
import { loadMine } from './cloud';

export const leave = () => launching.set(false);
/** Goes into a project from the start screen. Left from a project on the desktop, the project this window works on
 * stays here and the other opens in a window of its own (every project is a window); otherwise this window moves to
 * it. `inside` runs as soon as a window is on it, before the first-run look and layout are asked (a new cloud project's
 * first save starts there, not once they are answered). The window the project is in. */
export async function enter(id: string, inside?: (w: Win) => void): Promise<Win> {
  const w = here();
  const stay = leftProject() && !WEB && info()?.id !== id;
  leave();
  if (stay) {
    const other = await openProject(id);
    inside?.(other);
    return other;
  }
  if (info()?.id !== id) await goTo(id);
  inside?.(w);
  await w.run(askLayout);
  return w;
}

export const all = scoped<ProjectEntry[]>([]);
/** The list has come at least once in this window (until then its rows show in outline). */
export const allCame = scoped(false);
/** The cloud project a row is bringing to this computer (cloud_open), '' none. */
export const fetchingCloud = signal('');
/** How many times a window's start screen has asked for the list (Page), and which ask's answer it shows. */
const listAsks = perScope(() => ({ asked: 0, shown: 0 }));
/** The list read again, after a project's menu renamed, copied, took off or deleted one. */
export const reload = () => {
  const set = all.set;
  const came = allCame.set;
  const asks = listAsks();
  const n = ++asks.asked;
  return rpc('list_projects', {}).then(
    (list) => {
      if (n <= asks.shown) return;
      asks.shown = n;
      set(list);
      came(true);
    },
    () => came(true),
  );
};
/** What a row's menu changed in the cloud (moved it to another space): the cloud projects are asked for again. */
export const reloadCloud = () => loadMine(true);

/** The projects the AI is answering in on this server now, however the turn was started (this window, another, MCP),
 * asked every few seconds (working_projects reads memory only); one list for every window, as they share the server. */
export const workingIds = signal<string[]>([]);
/** The projects whose AI finished since the person last opened them: a green dot on the start screen until they do,
 * and their number on the Dock's or the taskbar's icon, as unread messages are. */
export const doneIds = signal<string[]>([]);
effect(() => {
  const n = doneIds().length;
  if (!WEB) void Notifications.setBadge(n).catch(() => {});
});
const nameOf = (dir: string) => dir.split(/[\\/]/).filter(Boolean).pop() ?? dir;
setInterval(() => {
  const s = untracked(scopes)[0];
  if (!s) return;
  void rpc('working_projects', {}, s).then(
    (l) => {
      const ids = l.map((p) => p.id);
      const was = untracked(workingIds);
      if (ids.join() === was.join()) return;
      // a project the AI just finished in: a green dot, and the system's notification while MOGA is not in front (a
      // project open in a window gets the conversation's own notification instead)
      const ended = was.filter((id) => !ids.includes(id));
      const dirs = new Map(untracked(lastDirs).map((p) => [p.id, p.dir]));
      for (const id of ended) {
        doneIds.update((d) => (d.includes(id) ? d : [...d, id]));
        if (!windowOf(id)) void notify('replyDone', { id: `project:${id}`, title: tr('launcher.done_title', { name: nameOf(dirs.get(id) ?? id) }), body: '' });
      }
      lastDirs.set([...l, ...untracked(lastDirs).filter((p) => !ids.includes(p.id))]);
      workingIds.set(ids);
    },
    () => {},
  );
}, 3000);
const lastDirs = signal<{ id: string; dir: string }[]>([]);
// a project a window is on is seen: its green dot goes
scopeEffect(() => {
  const id = info()?.id;
  if (!launching() && id && doneIds().includes(id)) doneIds.update((d) => d.filter((x) => x !== id));
});
/** Whether the AI is at work for this window: in its project, or on its start screen in any project. */
export const aiWorking = scopedComputed(() =>
  launching() ? workingIds().length > 0 : workingIds().includes(info()?.id ?? '') || chat()?.messages.at(-1)?.status === 'running',
);
// a turn started outside this window (another window, MCP) shows here once the server says the project is at work:
// the conversations are read again, and the one open is followed when it is the one answering
scopeEffect(() => {
  const id = info()?.id;
  if (launching() || !id || !workingIds().includes(id) || untracked(() => chat()?.messages.at(-1)?.status === 'running')) return;
  const w = here();
  void op<ChatSummary[]>('list_chats', {}, w).then(
    (list) =>
      w.run(() => {
        chats.set(list);
        const open = chat();
        if (open && list.some((c) => c.id === open.id && c.status === 'running')) void openChat(open.id);
      }),
    () => {},
  );
});
