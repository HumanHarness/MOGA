// The start screen's right-click menus (a held finger on a touch screen): a project in 最近, a Marketplace project in
// 发现项目 and one of the person's cloud projects, each with what its press does first and then what else there is to
// do with it. A project is renamed, copied, shown in its folder, taken off the list or deleted from here: deleting moves
// its whole folder to the system's Trash (delete_project), after asking with what goes; where there is no Trash it asks
// again before deleting for good. A project open in a window is deleted or taken off the list from here too: the
// question says its windows close (and that the AI's reply stops, when it is answering in it), and on yes they do
// (close-project.ts) before the operation stops the reply and lets go of the project (close: true).
import { Clipboard, platform } from 'nsh';
import { t as tr } from 'nsh/i18n';
import { rpc, WEB, type ProjectEntry } from '../api';
import { askFirst, askName } from '../ui/ask';
import type { MenuEntries } from '../ui/menu';
import { info, tellError } from '../store';
import { here, scoped } from '../scope';
import { openProject, windowOf } from '../windows';
import { closeWindowsOn, isOpen } from './close-project';
import { marketLink } from './market-link';
import { cloudLink } from './cloud-link';
import { sharePublicly } from './public-share';
import { folderName, indexed } from './home-nav';
import { pickFolder } from './folder';
import type { HubCard } from './online';
import { errorWords } from './error-words';

/** What the menu last did or why it could not, said under the projects: the start screen covers the window's toasts. */
export const launchNote = scoped<{ text: string; error?: boolean } | null>(null);

/** Puts `text` on the clipboard, said under the projects. */
function copy(text: string) {
  const w = here();
  const said = (ok: boolean) =>
    w.run(() => launchNote.set(ok ? { text: tr('menu.copied', { what: text }) } : { text: tr('launcher.menu.not_copied'), error: true }));
  void Clipboard.writeText(text).then(
    (r) => said(r !== 'failed'),
    () => said(false),
  );
}

/** The Trash by its name on this computer. */
const bin = () => tr(platform.os === 'macos' || platform.os === 'ios' ? 'launcher.menu.bin_mac' : 'launcher.menu.bin_other');

/** Runs an operation from the menu, saying how it went under the projects; then the list is read again. */
async function act(run: () => Promise<string>, reload: () => unknown, w = here()) {
  try {
    const said = await run();
    w.run(() => launchNote.set(said ? { text: said } : null));
  } catch (e) {
    w.run(() => launchNote.set({ text: (e as Error).message, error: true }));
  }
  await w.run(reload);
}

/** What else a yes does to a project open or at work: its windows close, the AI's reply in it stops. */
const closing = (p: ProjectEntry) => [isOpen(p.id) && tr('launcher.menu.closes_windows'), p.working && tr('launcher.menu.stops_reply')].filter(Boolean);
const said = (body: string, p: ProjectEntry) => [body, ...closing(p)].join('\n\n');

/** Asks first, then deletes the project: to the Trash where there is one; where moving it there fails (the web version,
 * a folder on another disk) it asks again before deleting it for good. Open in a window, its windows close first; `w`
 * is the window asking (read where its menu is made: a system menu's press comes with the last focused one). */
export async function deleteProject(p: ProjectEntry, reload: () => unknown, w = here()) {
  const trash = !WEB;
  const yes = await askFirst({
    title: tr('launcher.menu.delete_ask', { name: p.name }),
    body: said(trash ? tr('launcher.menu.delete_body', { dir: p.dir, bin: bin() }) : tr('launcher.menu.delete_body_forever', { dir: p.dir }), p),
    action: trash ? tr('launcher.menu.to_bin', { bin: bin() }) : tr('launcher.menu.delete_forever'),
  });
  if (!yes) return;
  w.run(() => closeWindowsOn(p.id));
  const gone = (forever: boolean) =>
    rpc('delete_project', { id: p.id, trash: !forever, close: true }, w).then((r) =>
      tr(r.trashed ? 'launcher.menu.deleted_bin' : 'launcher.menu.deleted', { name: p.name, bin: bin() }),
    );
  await act(
    async () => {
      if (!trash) return gone(true);
      try {
        return await gone(false);
      } catch (e) {
        if (!/could not move .* to the Trash/.test((e as Error).message)) throw e;
        const forever = await w.run(() =>
          askFirst({
            title: tr('launcher.menu.no_bin', { bin: bin() }),
            body: tr('launcher.menu.delete_body_forever', { dir: p.dir }),
            action: tr('launcher.menu.delete_forever'),
          }),
        );
        return forever ? gone(true) : '';
      }
    },
    reload,
    w,
  );
}

/** A project in 最近: open it (in a window of its own on the desktop), rename, duplicate, show its folder, copy its
 * folder or id, take it off the list, delete it. One whose folder is gone only goes off the list. */
export function projectMenu(p: ProjectEntry, o: { enter: (id: string) => unknown; reload: () => unknown; cloud?: string }): MenuEntries {
  const id = p.id;
  // the window this menu is in: the one asking, whichever has the focus when its item is chosen
  const at = here();
  const rename = async () => {
    const name = await askName({ title: tr('launcher.menu.rename_ask', { name: p.name }), name: p.name, action: tr('menu.rename') });
    if (!name) return;
    await act(
      async () => {
        await rpc('rename_project', { id, name }, at);
        for (const s of [at, windowOf(id)]) s?.run(() => info()?.id === id && info.set({ ...info()!, name }));
        return tr('launcher.menu.renamed', { name });
      },
      o.reload,
      at,
    );
  };
  const duplicate = async () => {
    const name = await askName({
      title: tr('launcher.menu.duplicate_ask', { name: p.name }),
      name: tr('launcher.menu.copy_of', { name: p.name }),
      action: tr('launcher.menu.duplicate_go'),
    });
    if (!name) return;
    await act(async () => tr('launcher.menu.duplicated', { name: (await rpc('duplicate_project', { id, name }, at)).name }), o.reload, at);
  };
  // taking a project open in a window off the list closes it: asked first
  const forget = async () => {
    if (closing(p).length) {
      const yes = await askFirst({
        title: tr('launcher.menu.forget_ask', { name: p.name }),
        body: said(tr('launcher.menu.forget_body', { dir: p.dir }), p),
        action: tr('launcher.menu.forget_go'),
      });
      if (!yes) return;
    }
    at.run(() => closeWindowsOn(id));
    await act(async () => (await rpc('forget_project', { id, close: true }, at), tr('launcher.menu.forgotten', { name: p.name })), o.reload, at);
  };
  // 移动到: another folder projects are kept in, or any folder picked; open in a window, it closes first (asked)
  const move = async (to: string | null) => {
    const picked = to ?? (await pickFolder());
    const folder =
      picked === 'unavailable'
        ? await askName({ title: tr('launcher.menu.move_ask', { name: p.name }), name: '', action: tr('launcher.menu.move_go') })
        : picked;
    if (!folder) return;
    if (closing(p).length) {
      const yes = await askFirst({
        title: tr('launcher.menu.move_ask', { name: p.name }),
        body: said(tr('launcher.menu.move_body', { dir: folder }), p),
        action: tr('launcher.menu.move_go'),
      });
      if (!yes) return;
    }
    at.run(() => closeWindowsOn(id));
    await act(
      async () => (await rpc('move_project', { id, folder, close: true }, at), tr('launcher.menu.moved', { name: p.name, to: folderName(folder) })),
      o.reload,
      at,
    );
  };
  const moveTo: MenuEntries = [
    ...indexed()
      .filter((f) => f !== p.folder)
      .map((f) => ({ label: folderName(f), icon: 'folder' as const, onSelect: () => void move(f), testID: `project-menu-move-${folderName(f)}-${id}` })),
    { type: 'separator' },
    { label: tr('launcher.menu.move_pick'), icon: 'folder-search', onSelect: () => void move(null), testID: `project-menu-move-pick-${id}` },
  ];
  if (p.missing)
    return [
      { label: tr('launcher.menu.copy_path'), icon: 'copy', onSelect: () => copy(p.dir), testID: `project-menu-path-${id}` },
      { type: 'separator' },
      { label: tr('launcher.menu.forget'), icon: 'list-x', onSelect: () => void forget(), testID: `project-menu-forget-${id}` },
    ];
  return [
    { label: tr('launcher.menu.open'), icon: 'folder-open', onSelect: () => void o.enter(id), testID: `project-menu-open-${id}` },
    !WEB && { label: tr('launcher.menu.new_window'), icon: 'app-window', onSelect: () => void openProject(id), testID: `project-menu-window-${id}` },
    !!o.cloud && { label: tr('cloud.copy_link'), icon: 'link', onSelect: () => copy(cloudLink(o.cloud!)), testID: `project-menu-link-${id}` },
    !!o.cloud && { label: tr('public.menu'), icon: 'globe', onSelect: () => sharePublicly(o.cloud!), testID: `project-menu-public-${id}` },
    { type: 'separator' },
    { label: tr('menu.rename'), icon: 'pencil-line', onSelect: () => void rename(), testID: `project-menu-rename-${id}` },
    { label: tr('launcher.menu.duplicate'), icon: 'copy-plus', onSelect: () => void duplicate(), testID: `project-menu-duplicate-${id}` },
    !WEB && { label: tr('launcher.menu.move'), icon: 'folder-input', submenu: moveTo, testID: `project-menu-move-${id}` },
    { type: 'separator' },
    !WEB && {
      label: tr(platform.os === 'macos' ? 'launcher.menu.reveal_mac' : 'launcher.menu.reveal'),
      icon: 'folder-search',
      onSelect: () => void rpc('reveal', { path: p.dir }, at).catch((e: Error) => at.run(() => launchNote.set({ text: e.message, error: true }))),
      testID: `project-menu-reveal-${id}`,
    },
    { label: tr('launcher.menu.copy_path'), icon: 'copy', onSelect: () => copy(p.dir), testID: `project-menu-path-${id}` },
    { label: tr('menu.copy_id'), icon: 'hash', onSelect: () => copy(id), testID: `project-menu-id-${id}` },
    { type: 'separator' },
    { label: tr('launcher.menu.forget'), icon: 'list-x', onSelect: () => void forget(), testID: `project-menu-forget-${id}` },
    {
      label: tr('launcher.menu.delete'),
      icon: 'trash',
      destructive: true,
      onSelect: () => void deleteProject(p, o.reload, at),
      testID: `project-menu-delete-${id}`,
    },
  ];
}

/** A Marketplace project in 发现项目: open a copy of it (its button's press), or copy its page to share. */
export function exploreMenu(c: HubCard, open: () => unknown): MenuEntries {
  return [
    { label: tr('cloud.open_copy'), icon: 'download', onSelect: () => void open(), testID: `explore-menu-open-${c.name}` },
    { label: tr('launcher.menu.copy_link'), icon: 'link', onSelect: () => copy(marketLink(c.name)), testID: `explore-menu-link-${c.name}` },
  ];
}

/** One of the person's cloud projects: open it (its button's press), copy its folder where it is on this computer. */
export function cloudMenu(
  p: { id: string; name: string; dir?: string; space?: string },
  open: () => unknown,
  moved?: () => unknown,
  spaces?: { me: string; orgs: { id: string; name: string; role: string }[] },
): MenuEntries {
  // another space it may go to: one's own, or an organization one is in; out of an organization only its admin takes it
  const from = spaces?.orgs.find((o) => o.id === p.space);
  const to = spaces
    ? [
        ...(p.space !== spaces.me && (!from || from.role !== 'member') ? [{ id: spaces.me, name: tr('cloud.my_space') }] : []),
        ...spaces.orgs.filter((o) => o.id !== p.space && (!from || from.role !== 'member')),
      ]
    : [];
  // the request, the reload and a refusal stay in the window whose menu it was
  const move = (space: string, w = here()) =>
    void rpc('cloud_move', { id: p.id, space }, w).then(
      () => w.run(() => moved?.()),
      (e: Error) => w.run(() => tellError(errorWords(e), e)),
    );
  return [
    { label: tr('cloud.open'), icon: 'folder-open', onSelect: () => void open(), testID: `cloud-menu-open-${p.id}` },
    // its address: opens it on another computer, or for a member of its organization (cloud-link.ts)
    { label: tr('cloud.copy_link'), icon: 'link', onSelect: () => copy(cloudLink(p.id)), testID: `cloud-menu-link-${p.id}` },
    // a read-only link anyone opens without an account (public-share.tsx)
    { label: tr('public.menu'), icon: 'globe', onSelect: () => sharePublicly(p.id), testID: `cloud-menu-public-${p.id}` },
    !!p.dir && { label: tr('launcher.menu.copy_path'), icon: 'copy', onSelect: () => copy(p.dir!), testID: `cloud-menu-path-${p.id}` },
    !!to.length && {
      label: tr('cloud.move_to'),
      icon: 'users',
      submenu: to.map((s) => ({
        label: s.name,
        icon: s.id === spaces!.me ? ('user' as const) : ('users' as const),
        onSelect: () => move(s.id),
        testID: `cloud-menu-move-${p.id}-${s.id}`,
      })),
      testID: `cloud-menu-move-${p.id}`,
    },
  ];
}
