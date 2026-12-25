import { isSourceComponent } from '../../core/library.ts';
// What the library does with a row, from its buttons, a double click or its menu (a right click, a held finger on a
// touch screen): open it in a tab, cite it in the conversation, copy it in from another project, export it, or publish
// it (or everything picked) to the Marketplace.
import { t as tr } from 'nsh/i18n';
import { rpc, type Ref } from '../api';
import { draftSkill, examples, mention, openTab, refresh, tell, tellError, unmention } from '../store';
import { isOpen, openSide, PREVIEW } from '../panels';
import { showChat } from './hub-view';
import { here, type Win } from '../scope';
import type { MenuEntries, MenuEntry } from '../ui/menu';
import { afterYes } from '../ui/ask';
import { RENAMED, renameItem } from './rename-item';
import { copy } from './copy';
import { dropGone, dropMissing } from './drop-gone';
import { missingFiles, openMissing, refetch, relink } from './missing';
import { startPublishFolder, startPublish, startPublishItems } from './publish';
import { descriptionOf, publishWay } from './publish-pick';
import { seek } from './assets-example';
import { compositionTab } from './open-composition';
import { allFolders, askRenameFolder, enter, moveFolder, moveRows, pickedRows, removeFolder } from './assets-folders';
import { browse, importing, keyOf, picked, refOf, type Row } from './assets-library';
import { tagging, taggable } from './assets-tags';
import { importTokens } from './assets-tokens';
import { openExport } from './export';
import { colourChoices } from './media-colour';
import { coverEntry } from './project-cover';
import { importFromProject } from './imports';
import { exportVia, outOf } from './library-export';
import { kindOf, openTokens } from './tokens';
import { errorWords } from './error-words';
import { transcribeEntries } from './transcribe';

/** What a double click (or 打开) does: compositions, assets and references open in a tab; a mark opens its video. */
/** Puts a row into the conversation's message: a skill as the /skill it asks for, anything else as a reference. */
export function cite(r: Row, quiet = false) {
  const ref = refOf(r);
  if (r.kind === 'skill') draftSkill.set(r.name);
  else if (ref) mention(ref);
  else return;
  if (!quiet)
    said(r.kind === 'skill' ? tr('library.skill_used', { name: r.name }) : tr('library.quoted', { title: r.title }), ref ? [ref] : [], r.kind === 'skill');
}
/** The snack bar after citing: what went where, and a step on (to the conversation when it is not showing, else undo). */
export function said(text: string, refs: Ref[], skill = false) {
  if (!isOpen('chat'))
    return tell(text, {
      label: tr('common.go_see'),
      run: () => showChat(),
    });
  tell(text, {
    label: tr('shortcut.undo'),
    run: () => (skill ? draftSkill.set('') : refs.forEach(unmention)),
  });
}
/** What a row's own button does: open it in a tab, or for what has no tab (a template, a skill) cite it. As in After
 * Effects, a shape, a text or a component is seen in the compositions that use it, never opened on its own. */
export const opens = (r: Row) =>
  r.kind !== 'asset' &&
  r.kind !== 'template' &&
  r.kind !== 'codebase' &&
  r.kind !== 'document' &&
  r.kind !== 'component' &&
  (r.kind !== 'media' || r.media === 'image' || r.media === 'audio');
/** Opens a tab in the preview, and shows the preview if it was hidden or behind another panel's tab, so the press
 * always lands on what it opened. */
function openPreview(t: Parameters<typeof openTab>[0]) {
  openTab(t);
  openSide(PREVIEW);
}
/** A file still coming into the project (its placeholder in the library): its tab shows how far it has got, then the
 * file itself once it is in (preview-media.tsx). */
export function openComing(j: { path?: string }) {
  if (!j.path) return;
  openPreview({ kind: /\.(mp4|mov|webm|m4v|mkv|mxf)$/i.test(j.path) ? 'reference' : 'media', name: j.path });
}
export function open(r: Row) {
  if (r.project) return void importRow(r);
  // a file that is not there opens the list of missing files, at it
  if (r.missing) return openMissing(r.missing.src);
  if (!opens(r)) return cite(r);
  // a composition written in TSX opens as its file, read and edited by its layers' nodes (tsx-open.ts)
  if (r.tsx) return openPreview({ kind: 'tsx', name: r.tsx });
  if (r.inline) {
    const { composition, parent, element, start } = r.inline;
    openPreview({ kind: 'doc', name: `layer:${composition}#${parent}#${element}` });
    return seek(start);
  }
  if (r.kind === 'composition' || r.kind === 'reference' || r.kind === 'media') openPreview({ kind: r.kind, name: r.name });
  // a rule, a skill or a code file is text: it opens to be read
  else if (r.kind === 'rule' || r.kind === 'skill' || r.kind === 'code') openPreview({ kind: 'doc', name: `${r.kind}:${r.name}` });
  // a token opens in the project's tokens, to be set
  else if (r.kind === 'token') openTokens(kindOf(r.type ?? ''), { token: `{${r.name}}` });
  else if (r.kind === 'example') {
    const e = examples().find((x) => x.id === r.name);
    if (e?.reference) openPreview({ kind: 'reference', name: e.reference });
    else if (e?.composition) openPreview(compositionTab(e.composition));
    else if (e?.asset) openPreview({ kind: 'asset', name: e.asset });
    if (e && (e.t !== undefined || e.from !== undefined)) seek(e.t ?? e.from ?? 0);
  }
}
/** Copies another project's composition or asset into this one; the copy is this project's own from then on. */
export async function importRow(r: Row) {
  if (!r.project) return;
  if (r.kind === 'token') return importTokens([r]);
  importing.set(keyOf(r));
  const w = here();
  try {
    // a job like any import: on the imports card while it copies, and kept there with why if it fails
    const from = r.project.id;
    const got = await w.run(() =>
      importFromProject(r.title, () =>
        rpc(
          'import_item',
          {
            project: from,
            kind: r.kind as 'composition' | 'asset',
            name: r.name,
          },
          w,
        ),
      ),
    );
    await w.run(refresh);
    await w.run(browse);
    w.run(() => {
      if (r.kind === 'composition') openTab({ kind: r.kind, name: got.name });
      tell(tr('library.copied_in', { title: r.title }));
    });
  } catch (e) {
    if (!(e as { cancelled?: boolean }).cancelled) w.run(() => tellError(errorWords(e), e));
  } finally {
    w.run(() => importing.set(''));
  }
}

/** The menu a right click (or a held finger on a touch screen) opens on a row or a card: what its buttons do and more.
 * It acts on everything picked when the row is among them (as Finder's does), else on the row alone. */
export const menuOf = (r: Row) => (): MenuEntries => {
  if (r.project)
    return [
      {
        label: tr('library.import'),
        icon: 'folder-input',
        disabled: !!importing(),
        onSelect: () => void importRow(r),
      },
    ];
  const rows = picked().includes(keyOf(r)) ? pickedRows().filter((x) => !x.project) : [r];
  const many = rows.length > 1;
  const out: (MenuEntry | false)[] = [];
  const lost = !many && r.missing ? missingFiles().find((m) => m.src === r.missing!.src) : undefined;
  if (lost) {
    out.push({ label: tr('missing.relink'), icon: 'link', onSelect: () => void relink(lost), testID: `menu-relink-${r.name}` });
    if (lost.from) out.push({ label: tr('missing.refetch'), icon: 'download', onSelect: () => void refetch(lost), testID: `menu-refetch-${r.name}` });
  }
  if (!many && opens(r) && !r.missing) out.push({ label: tr('library.menu_open'), icon: 'app-window', onSelect: () => open(r) });
  if (!many && !r.missing && !r.cloud && !r.inline && (r.kind === 'reference' || (r.kind === 'media' && (r.media === 'image' || r.media === 'video'))))
    out.push({ label: tr('library.log_menu'), icon: 'palette', testID: 'menu-colour-' + r.name, submenu: colourChoices(r.name) });
  // the project's cover: a composition's frame, or a picture or a video kept with it
  if (!many && !r.missing && !r.inline && (r.kind === 'composition' || (r.kind === 'media' && (r.media === 'image' || r.media === 'video'))))
    out.push(coverEntry(r.kind === 'composition' ? { composition: r.name } : { media: r.name }, r.title, `menu-cover-${r.kind}-${r.name}`));
  out.push(...transcribeEntries(rows, `${r.kind}-${r.name}`));
  const cited = rows.filter((x) => x.kind === 'skill' || refOf(x));
  if (cited.length)
    out.push({
      label: cited.length > 1 ? tr('library.cite_n', { n: cited.length }) : tr('library.menu_cite'),
      icon: 'at-sign',
      onSelect: () => (cited.length > 1 ? citeAll(cited) : cite(cited[0]!)),
    });
  const o = outOf(rows);
  if (o.comps.length)
    out.push({
      label: o.comps.length > 1 ? tr('library.export_as_video', { n: o.comps.length }) : tr('library.export_as_video_one'),
      icon: 'film',
      onSelect: () => openExport(o.comps),
    });
  if (o.files.length)
    out.push({
      label: o.files.length > 1 ? tr('library.export_as_files', { n: o.files.length }) : tr('library.export_as_file_one'),
      icon: 'download',
      onSelect: () => exportVia(rows, 'files'),
    });
  if (rows.every(taggable))
    out.push({
      label: tr('library.tags.edit'),
      icon: 'hash',
      onSelect: () => {
        // the editor opens from the tag button of what is picked
        if (!many) picked.set([keyOf(r)]);
        tagging.set(many ? 'picked' : `${r.kind}-${r.name}`);
      },
    });
  // to the Marketplace: one project component as its own package, anything else a bundle carries as a bundle
  const publishing = publishEntry(rows);
  if (publishing) out.push(publishing);
  // filing, naming and deleting: what the library's operations already do, from the menu
  const filed = rows.every((x) => !x.inline && !isSourceComponent(x)) ? rows.filter((x) => FILED.has(x.kind)) : [];
  out.push(
    { type: 'separator' },
    filed.length > 0 && {
      label: tr('menu.library.move'),
      icon: 'folder-input',
      submenu: [
        { label: tr('library.top'), icon: 'house', onSelect: () => void moveRows(filed, '') },
        ...allFolders().map((f) => ({ label: f, icon: 'folder' as const, onSelect: () => void moveRows(filed, f) })),
      ],
      testID: `menu-move-${r.kind}-${r.name}`,
    },
    !many &&
      !r.inline &&
      !isSourceComponent(r) &&
      RENAMED.has(r.kind) && {
        label: tr('menu.library.rename'),
        icon: 'pencil-line',
        onSelect: () => void renameItem(r.kind, r.name, r.title),
        testID: `menu-rename-${r.kind}-${r.name}`,
      },
    !many && { label: tr('menu.copy_name'), icon: 'copy', onSelect: () => void copy(r.name, r.title), testID: `menu-copy-${r.kind}-${r.name}` },
  );
  const w = here();
  const gone = rows.filter((x) => !x.inline && !isSourceComponent(x) && DELETE[x.kind]);
  if (gone.length && gone.length === rows.length)
    out.push(
      { type: 'separator' },
      {
        label: tr('menu.library.delete'),
        icon: 'trash',
        destructive: true,
        onSelect: afterYes(
          {
            title: many ? tr('menu.library.delete_ask_n', { n: gone.length }) : tr('menu.library.delete_ask', { name: r.title }),
            body: tr('menu.library.delete_body'),
            action: tr('menu.delete'),
          },
          () => deleteRows(gone, w),
        ),
        testID: `menu-delete-${r.kind}-${r.name}`,
      },
    );
  return out;
};

/** What a library folder can hold (move_to_folder's kinds). */
const FILED = new Set(['composition', 'asset', 'reference', 'template', 'example']);
/** How each kind the library can delete is deleted (a commit each, which History brings back). */
const DELETE: Partial<Record<string, (r: Row, w: Win) => Promise<unknown>>> = {
  composition: (r, w) => rpc('delete_composition', { name: r.name }, w),
  asset: (r, w) => rpc('delete_asset', { name: r.name }, w),
  reference: (r, w) => rpc('delete_reference', { path: r.name }, w),
  example: (r, w) => rpc('remove_example', { id: r.name }, w),
};
async function deleteRows(rows: Row[], w: Win) {
  try {
    for (const r of rows) {
      await w.run(() => DELETE[r.kind]!(r, w));
      // Another composition may already have taken the deleted one's name.
      const kind = r.kind;
      if (kind === 'composition') await w.run(dropMissing);
      else if (kind === 'asset' || kind === 'reference') w.run(() => dropGone([{ kind, name: r.name }]));
    }
    w.run(() => tell(rows.length > 1 ? tr('menu.library.deleted_n', { n: rows.length }) : tr('menu.library.deleted', { name: rows[0]!.title })));
  } catch (e) {
    w.run(() => tellError(errorWords(e), e));
  }
  await w.run(refresh);
  await w.run(browse);
}
/** To the Marketplace: one project component as its own package, anything else a bundle carries as a bundle of exactly
 * what is picked (what cannot go is shown left out, with why); signed out, it asks to sign in first. */
export function publishEntry(rows: Row[]): MenuEntry | null {
  const way = publishWay(rows);
  const r = rows[0];
  if (!way || !r) return null;
  return {
    label: tr('publish.item_menu'),
    icon: 'cloud-upload',
    onSelect: () => (way === 'component' ? startPublish(r.name, r.title, descriptionOf(r)) : startPublishItems(rows)),
    testID: `menu-publish-${r.kind}-${r.name}`,
  };
}
/** A folder's right-click menu: open, rename, move it into another, publish it as a bundle, and remove it (what it
 * holds moves up a level, nothing is deleted). */
export const folderMenu = (f: { path: string; name: string }) => (): MenuEntries => {
  const parent = f.path.includes('/') ? f.path.slice(0, f.path.lastIndexOf('/')) : '';
  // not into itself or a folder inside it, and not where it already is
  const into = allFolders().filter((x) => x !== f.path && !x.startsWith(`${f.path}/`) && x !== parent);
  return [
    { label: tr('library.folder_open'), icon: 'folder-open', onSelect: () => enter(f.path), testID: `menu-open-folder-${f.path}` },
    { label: tr('menu.library.rename'), icon: 'pencil-line', onSelect: () => void askRenameFolder(f), testID: `menu-rename-folder-${f.path}` },
    (parent || into.length > 0) && {
      label: tr('menu.library.move'),
      icon: 'folder-input',
      submenu: [
        ...(parent ? [{ label: tr('library.top'), icon: 'house' as const, onSelect: () => void moveFolder(f.path, '') }] : []),
        ...into.map((x) => ({ label: x, icon: 'folder' as const, onSelect: () => void moveFolder(f.path, x) })),
      ],
      testID: `menu-move-folder-${f.path}`,
    },
    { type: 'separator' },
    {
      label: tr('account.publish_folder_menu'),
      icon: 'cloud-upload',
      onSelect: () => void startPublishFolder(f.path, f.name),
    },
    { type: 'separator' },
    {
      label: tr('menu.library.delete_folder'),
      icon: 'trash',
      destructive: true,
      onSelect: afterYes(
        { title: tr('menu.library.delete_folder_ask', { name: f.name }), body: tr('menu.library.delete_folder_body'), action: tr('menu.delete') },
        () => void removeFolder(f),
      ),
      testID: `menu-delete-folder-${f.path}`,
    },
  ];
};
export function citeAll(rows: Row[]) {
  rows.forEach((r) => cite(r, true));
  said(
    tr('library.quoted_n', { n: rows.length }),
    rows.map(refOf).filter((x): x is Ref => !!x),
  );
}
