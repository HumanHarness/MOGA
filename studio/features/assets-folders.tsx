// The library's folders: going into one, making, renaming and moving rows between them, the breadcrumbs, and dragging
// rows onto a folder or a crumb. Split from assets.tsx.
import { unzoom } from '../ui/zoom';
import { computed, untracked, platform, Text, View, type PanEvent, type ViewRef } from 'nsh';
import { Button as Press } from 'nsh/base';
import { Icon } from '../ui/icon';
import { rpc } from '../api';
import { askName } from '../ui/ask';
import { tell, tellError } from '../store';
import { beforeProject } from '../before-project';
import { t as tr } from 'nsh/i18n';
import { here, perScope, scoped, scopeEffect } from '../scope';
import { browse, folder, items, keyOf, listing, newName, picked, renaming, scope, type Row } from './assets-library';
import { dropHint, dropOnTimeline, libraryCarried } from './timeline-drop';
import { errorWords } from './error-words';

export const enter = (f: string) => {
  folder.set(f);
  picked.set([]);
};
export async function moveRows(rows: Row[], to: string) {
  const w = here();
  await rpc('move_to_folder', { folder: to, items: rows.map((r) => ({ kind: r.kind, name: r.name })) });
  await w.run(() => {
    picked.set([]);
    tell(tr('library.moved', { n: rows.length, to: to || tr('library.top') }), { label: tr('common.go_see'), run: () => enter(to) });
    return browse();
  });
}
/** The picked rows still listed here. */
export const pickedRows = () => items().filter((r) => picked().includes(keyOf(r)));
/** 新建文件夹 makes the folder at once, named 新建文件夹 (in the Studio's language; 新建文件夹 1, 2… when that name
 * is taken here), and opens its name to be typed over. */
export async function makeFolder() {
  const base = tr('library.new_folder_name');
  const taken = new Set((listing()?.folders ?? []).map((f) => f.name));
  let name = base;
  for (let i = 1; taken.has(name); i++) name = `${base} ${i}`;
  const path = folder() ? `${folder()}/${name}` : name;
  const w = here();
  await rpc('make_folder', { folder: path });
  await w.run(async () => {
    await browse();
    newName.set(name);
    renaming.set(path);
  });
}
/** The name typed (Enter, or the person going on to something else: another folder, a pick): the folder takes it. Empty or unchanged keeps the old one. */
export async function renameFolder() {
  const from = renaming();
  if (!from) return;
  renaming.set(null);
  const name = newName().trim().replaceAll('/', ' ');
  const parent = from.includes('/') ? from.slice(0, from.lastIndexOf('/')) : '';
  if (!name || name === from.slice(parent ? parent.length + 1 : 0)) return;
  const w = here();
  try {
    await rpc('rename_folder', { folder: from, to: parent ? `${parent}/${name}` : name });
  } catch (e) {
    w.run(() => tellError(tr('library.rename_error', { why: errorWords(e) }), e));
  }
  await w.run(() => browse());
}

/** Renames a folder from its right-click menu: asks for the new name, as an item's 重命名 does. */
export async function askRenameFolder(f: { path: string; name: string }) {
  const to = (await askName({ title: tr('menu.library.rename_ask', { name: f.name }), name: f.name, action: tr('menu.rename') }))?.trim().replaceAll('/', ' ');
  if (!to || to === f.name) return;
  const parent = f.path.includes('/') ? f.path.slice(0, f.path.lastIndexOf('/')) : '';
  const w = here();
  try {
    await rpc('rename_folder', { folder: f.path, to: parent ? `${parent}/${to}` : to });
  } catch (e) {
    w.run(() => tellError(tr('library.rename_error', { why: errorWords(e) }), e));
  }
  await w.run(() => browse());
}
/** Moves a folder, with everything filed under it, into another (or to the top: ''). */
export async function moveFolder(from: string, to: string) {
  const name = from.slice(from.lastIndexOf('/') + 1);
  const w = here();
  try {
    await rpc('rename_folder', { folder: from, to: to ? `${to}/${name}` : name });
    w.run(() => tell(tr('library.moved', { n: 1, to: to || tr('library.top') }), { label: tr('common.go_see'), run: () => enter(to) }));
  } catch (e) {
    w.run(() => tellError(tr('library.rename_error', { why: errorWords(e) }), e));
  }
  await w.run(() => browse());
}
/** Removes a folder and the folders in it; what was filed there moves up to its parent, nothing is deleted. */
export async function removeFolder(f: { path: string; name: string }) {
  const w = here();
  try {
    await rpc('remove_folder', { folder: f.path });
    w.run(() => tell(tr('library.folder_removed', { name: f.name })));
  } catch (e) {
    w.run(() => tellError(errorWords(e), e));
  }
  await w.run(() => browse());
}

// going on to something else (another folder, other projects, a pick) settles the name being typed
scopeEffect(() => {
  folder();
  scope();
  picked();
  untracked(() => renaming() && void renameFolder());
});

/** Every folder, for "移动到…". */
export const allFolders = scoped<string[]>([]);
scopeEffect(() => {
  listing();
  if (beforeProject()) return;
  const w = here();
  void rpc('browse', {
    folder: '',
    deep: false,
  }).then(async (top) => {
    const out: string[] = [];
    const walk = async (fs: { path: string }[]) => {
      for (const f of fs) {
        out.push(f.path);
        await walk((await rpc('browse', { folder: f.path }, w)).folders);
      }
    };
    await walk(top.folders);
    w.run(() => allFolders.set(out));
  });
});

export function Crumbs() {
  const parts = computed(() => (folder() ? folder().split('/') : []));
  return (
    <View class="flex-row flex-wrap items-center gap-(--space-1) px-(--space-4) pb-(--space-2)" testID="crumbs">
      <Press
        onPress={() => enter('')}
        {...dropProps('', 'crumb')}
        class={`rounded-(--radius-sm) px-(--space-2) py-(--space-1) ${dropFill('')}`}
        accessibilityLabel={tr('library.back_to_top')}
        testID="crumb-top"
      >
        <Text class={`text-(length:--type-body-small) leading-(--type-body-small-line) ${folder() ? 'text-muted-foreground' : 'font-medium text-foreground'}`}>
          {tr('panel.library')}
        </Text>
      </Press>
      {parts().map((p, k) => (
        <>
          <Icon name="chevron-right" size={16} tone="muted-foreground" />
          <Press
            onPress={() =>
              enter(
                parts()
                  .slice(0, k + 1)
                  .join('/'),
              )
            }
            {...dropProps(
              parts()
                .slice(0, k + 1)
                .join('/'),
              'crumb',
            )}
            class={`rounded-(--radius-sm) px-(--space-2) py-(--space-1) ${dropFill(
              parts()
                .slice(0, k + 1)
                .join('/'),
            )}`}
            accessibilityLabel={tr('library.open_folder', { name: p })}
          >
            <Text
              class={`tabular-nums text-(length:--type-body-small) leading-(--type-body-small-line) ${k === parts().length - 1 ? 'font-medium text-foreground' : 'text-muted-foreground'}`}
            >
              {p}
            </Text>
          </Press>
        </>
      ))}
    </View>
  );
}

/** A finger starts a drag only by moving sideways, so a swipe up or down on a row scrolls the list; a mouse drags any
 * way. */
export const DRAG_SIDEWAYS = platform.desktop ? undefined : { activeOffsetX: 10, failOffsetY: 10 };

/** The rows being dragged (the picked ones when the drag starts on one of them), and the folder under the pointer. */
export const carrying = scoped<Row[] | null>(null);
export const dropOn = scoped<string | null>(null);
export const carried = (r: Row) => !!carrying()?.some((x) => keyOf(x) === keyOf(r));
/** The places a drag can be let go over (a folder, the row to go up, a crumb of the path), by the folder they stand for. */
export const drops = perScope(() => new Map<string, { to: string; ref: ViewRef }>());
/** The folder whose place holds a point in the window, if any. */
export async function dropAt(p: { x: number; y: number }) {
  for (const { to, ref } of drops().values()) {
    const m = await ref.measure().catch(() => null);
    if (!m) continue;
    const { x, y } = m.pagePosition;
    if (p.x >= x && p.y >= y && p.x <= x + m.bounds.size.width && p.y <= y + m.bounds.size.height) return to;
  }
  return null;
}
/** Dragging a row files it: let go over a folder, the row to go up, or a crumb of the path, and it moves there (the
 * picked rows with it). Let go over the timeline's lanes, it goes into the composition there (timeline-drop.ts). Rows
 * of another project stay where they are; let go anywhere else, nothing moves. */
export const dragProps = (r: Row) => ({
  panActivation: DRAG_SIDEWAYS,
  onPanStart: () => {
    if (r.project || r.inline) return;
    const many = picked().includes(keyOf(r)) ? pickedRows().filter((x) => !x.project) : [];
    if (many.some((x) => x.inline)) return;
    carrying.set(many.length > 1 ? many : [r]);
    libraryCarried.set(true);
  },
  onPanEnd: (e: PanEvent) => {
    const rows = carrying();
    carrying.set(null);
    libraryCarried.set(false);
    dropOn.set(null);
    if (!rows || e.cancelled) return void dropHint.set(null);
    const w = here();
    const p = unzoom({ x: e.origin.x + e.translation.x, y: e.origin.y + e.translation.y });
    // let go over the timeline's lanes, they go into the composition there; else over a folder, they are filed
    void dropOnTimeline(rows, p, w).then(async (done) => {
      if (done) return;
      const to = await dropAt(p);
      const moving = to === null ? [] : rows.filter((x) => x.folder !== to);
      if (to !== null && moving.length) w.run(() => void moveRows(moving, to));
    });
  },
});
/** What a place takes a drag with: it files itself for dropAt, and is lit while a drag is over it. */
export const dropProps = (to: string, place = 'folder') => ({
  ref: (v: ViewRef) => {
    drops().set(`${place}:${to}`, { to, ref: v });
  },
  onMouseEnter: () => carrying() && dropOn.set(to),
  onMouseLeave: () => dropOn() === to && dropOn.set(null),
});
/** A drop place's fill: quiet while something is dragged, stronger under the pointer, the hover's otherwise. */
export const dropFill = (to: string, idle = 'hover:bg-accent') => (carrying() ? (dropOn() === to ? 'bg-primary/25' : 'bg-primary/10') : idle);
