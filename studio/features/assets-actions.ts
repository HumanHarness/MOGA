// What the library does with a row, from its buttons, a double click or its menu (a right click, a held finger on a
// touch screen): open it in a tab, cite it in the conversation, copy it in from another project, export it, or publish
// it (or everything picked) to the Marketplace.
import { t as tr } from 'nsh/i18n';
import { op, type Ref } from '../api';
import { draftSkill, examples, mention, openTab, refresh, tell, tellError, unmention } from '../store';
import { isOpen, openSide, PREVIEW } from '../panels';
import { here } from '../scope';
import type { MenuEntry } from '../ui/menu';
import { startPublish, startPublishFolder, startPublishItems } from './publish';
import { descriptionOf, publishWay } from './publish-pick';
import { seek } from './assets-example';
import { pickedRows } from './assets-folders';
import { browse, importing, keyOf, picked, type Row } from './assets-library';
import { tagging, taggable } from './assets-tags';
import { importTokens } from './assets-tokens';
import { openExport } from './export';
import { importFromProject } from './imports';
import { exportVia, outOf } from './library-export';
import { kindOf, openTokens } from './tokens';

/** What a double click (or 打开) does: compositions, assets and references open in a tab; a mark opens its video. */
/** Puts a row into the conversation's message: a skill as the /skill it asks for, anything else as a reference. */
export function cite(r: Row, quiet = false) {
  const ref = r.kind === 'skill' ? null : refOf(r);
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
      run: () => openSide('chat'),
    });
  tell(text, {
    label: tr('shortcut.undo'),
    run: () => (skill ? draftSkill.set('') : refs.forEach(unmention)),
  });
}
/** What a row's own button does: open it in a tab, or for what has no tab (a template, a skill) cite it. */
export const opens = (r: Row) =>
  r.kind !== 'template' &&
  r.kind !== 'codebase' &&
  r.kind !== 'site' &&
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
  openPreview({ kind: /\.(mp4|mov|webm|m4v|mkv)$/i.test(j.path) ? 'reference' : 'media', name: j.path });
}
export function open(r: Row) {
  if (r.project) return void importRow(r);
  if (!opens(r)) return cite(r);
  if (r.kind === 'composition' || r.kind === 'asset' || r.kind === 'reference' || r.kind === 'media') openPreview({ kind: r.kind, name: r.name });
  // a rule, a skill or a code file is text: it opens to be read
  else if (r.kind === 'rule' || r.kind === 'skill' || r.kind === 'code') openPreview({ kind: 'doc', name: `${r.kind}:${r.name}` });
  // a token opens in the project's tokens, to be set
  else if (r.kind === 'token') openTokens(kindOf(r.type ?? ''), { token: `{${r.name}}` });
  else if (r.kind === 'example') {
    const e = examples().find((x) => x.id === r.name);
    if (e?.reference) openPreview({ kind: 'reference', name: e.reference });
    else if (e?.composition) openPreview({ kind: 'composition', name: e.composition });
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
        op<{ name: string }>('import_item', {
          project: from,
          kind: r.kind,
          name: r.name,
        }),
      ),
    );
    await w.run(refresh);
    await w.run(browse);
    w.run(() => {
      if (r.kind === 'composition' || r.kind === 'asset') openTab({ kind: r.kind, name: got.name });
      tell(tr('library.copied_in', { title: r.title }));
    });
  } catch (e) {
    if (!(e as { cancelled?: boolean }).cancelled) w.run(() => tellError((e as Error).message, e));
  } finally {
    w.run(() => importing.set(''));
  }
}
export const refOf = (r: Row): Ref | null =>
  r.project || r.kind === 'skill' || r.kind === 'component'
    ? null
    : r.kind === 'example'
      ? { kind: 'example', id: r.name, label: r.title }
      : { kind: r.kind, id: r.name, label: r.title };

/** The menu a right click (or a held finger on a touch screen) opens on a row or a card: what its buttons do and more.
 * It acts on everything picked when the row is among them (as Finder's does), else on the row alone. */
export const menuOf = (r: Row) => (): MenuEntry[] => {
  if (r.project)
    return [
      {
        label: tr('library.import'),
        disabled: !!importing(),
        onSelect: () => void importRow(r),
      },
    ];
  const rows = picked().includes(keyOf(r)) ? pickedRows().filter((x) => !x.project) : [r];
  const many = rows.length > 1;
  const out: MenuEntry[] = [];
  if (!many && opens(r)) out.push({ label: tr('library.menu_open'), onSelect: () => open(r) });
  const cited = rows.filter((x) => x.kind === 'skill' || refOf(x));
  if (cited.length)
    out.push({
      label: cited.length > 1 ? tr('library.cite_n', { n: cited.length }) : tr('library.menu_cite'),
      onSelect: () => (cited.length > 1 ? citeAll(cited) : cite(cited[0]!)),
    });
  const o = outOf(rows);
  if (o.comps.length)
    out.push({
      label: o.comps.length > 1 ? tr('library.export_as_video', { n: o.comps.length }) : tr('library.export_as_video_one'),
      onSelect: () => openExport(o.comps),
    });
  if (o.files.length)
    out.push({
      label: o.files.length > 1 ? tr('library.export_as_files', { n: o.files.length }) : tr('library.export_as_file_one'),
      onSelect: () => exportVia(rows, 'files'),
    });
  if (rows.every(taggable))
    out.push({
      label: tr('library.tags.edit'),
      onSelect: () => {
        // the editor opens from the tag button of what is picked
        if (!many) picked.set([keyOf(r)]);
        tagging.set(many ? 'picked' : `${r.kind}-${r.name}`);
      },
    });
  const publishing = publishEntry(rows);
  if (publishing) out.push(publishing);
  return out;
};
/** To the Marketplace: one project component as its own package, anything else a bundle carries as a bundle of exactly
 * what is picked (what cannot go is shown left out, with why); signed out, it asks to sign in first. */
export function publishEntry(rows: Row[]): MenuEntry | null {
  const way = publishWay(rows);
  const r = rows[0];
  if (!way || !r) return null;
  return {
    label: tr('publish.item_menu'),
    onSelect: () => (way === 'component' ? startPublish(r.name, r.title, descriptionOf(r)) : startPublishItems(rows)),
  };
}
export const folderMenu = (f: { path: string; name: string }) => (): MenuEntry[] => [
  {
    label: tr('account.publish_folder_menu'),
    onSelect: () => void startPublishFolder(f.path, f.name),
  },
];
export function citeAll(rows: Row[]) {
  rows.forEach((r) => cite(r, true));
  said(
    tr('library.quoted_n', { n: rows.length }),
    rows.map(refOf).filter((x): x is Ref => !!x),
  );
}
