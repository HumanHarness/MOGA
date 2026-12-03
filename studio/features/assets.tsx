// Assets: one browser over the library (compositions, 素材 of every kind, skills) with folders, kind chips and a search
// across every folder; + brings files in. Pointing and judging happen on the timeline under the preview.
import { computed, effect, Scroll, signal, Text, View, type JSX, type ScrollRef } from 'nsh';
import { Button as Press } from 'nsh/base';
import { Button, IconButton } from '../ui/button';
import { Chip } from '../ui/chip';
import { TextField } from '../ui/field';
import { Empty, Picture } from '../ui/surface';
import { Enter } from '../ui/motion';
import { LinearProgress } from '../ui/progress';
import { Icon } from '../ui/icon';
import { Picker, SplitButton } from '../ui/select';
import { op, fileUrl, outUrl, type Example } from '../api';
import { draftSkill, examples, mention, openTab, playing, refresh, tell, unmention } from '../store';
import type { Ref } from '../api';
import { isOpen, openSide, PREVIEW } from '../panels';
import { sounding, toggleSound } from './listen';
import { concentric } from '../ui/shape';
import { kindOf, openTokens } from './tokens';
import { OnlinePane } from './online';
import { startPublish, startPublishFolder } from './account';

import { spot } from '../ui/spot';
import { popMenu, RightMenu, type MenuEntry } from '../ui/menu';
import { openExport } from './export';
import { ExportPicked } from './library-export';
import { t as tr } from 'nsh/i18n';
import { bind, here, perScope, scoped } from '../scope';
import { allFolders, Crumbs, carried, dragProps, dropFill, dropProps, enter, makeFolder, moveRows, pickedRows, renameFolder } from './assets-folders';
import { codePath, linkCodebase, linking } from './assets-import';
import {
  fraction,
  iconOf as jobIcon,
  ImportPlaceholder,
  importBytes,
  importFiles,
  importFromProject,
  importPaths,
  importPicked,
  incoming,
  JobActions,
  status,
  type Job,
} from './imports';
import { ClashDialog, importTokens } from './assets-tokens';
import { ActiveFilters, FilterMenu, filtersOn } from './assets-filters';
export { LibraryViewSwitch } from './assets-filters';
import { ExampleCard, seek } from './assets-example';
export { ExampleCard, ExampleMedia } from './assets-example';
import {
  KIND_NAME,
  browse,
  demo,
  folder,
  iconOf,
  isFresh,
  items,
  keyOf,
  kinds,
  listing,
  localDetail,
  sortedDetail,
  media,
  newName,
  parentOf,
  picked,
  query,
  renaming,
  scope,
  sort,
  order,
  type Kind,
  type Row,
  view,
  importing,
} from './assets-library';
export { type Imported, browse, hideDemoRows, libraryRows, libraryView, localDetail, setView, showDemoRows } from './assets-library';
import { openFormat } from './format';

/** Bytes as base64, a chunk at a time (a long argument list would overflow the stack). */
// ---- the library as one browser, like After Effects' Project panel: folders, then everything filed in them, of every
// kind. A click selects, a double click opens it in a tab; search and the kind chips look in every folder below.

/** What a double click (or 打开) does: compositions, assets and references open in a tab; a mark opens its video. */
/** Puts a row into the conversation's message: a skill as the /skill it asks for, anything else as a reference. */
function cite(r: Row, quiet = false) {
  const ref = r.kind === 'skill' ? null : refOf(r);
  if (r.kind === 'skill') draftSkill.set(r.name);
  else if (ref) mention(ref);
  else return;
  if (!quiet)
    said(r.kind === 'skill' ? tr('library.skill_used', { name: r.name }) : tr('library.quoted', { title: r.title }), ref ? [ref] : [], r.kind === 'skill');
}
/** The snack bar after citing: what went where, and a step on (to the conversation when it is not showing, else undo). */
function said(text: string, refs: Ref[], skill = false) {
  if (!isOpen('chat')) return tell(text, { label: tr('common.go_see'), run: () => openSide('chat') });
  tell(text, { label: tr('shortcut.undo'), run: () => (skill ? draftSkill.set('') : refs.forEach(unmention)) });
}
/** What a row's own button does: open it in a tab, or for what has no tab (a template, a skill) cite it. */
const opens = (r: Row) =>
  r.kind !== 'template' &&
  r.kind !== 'codebase' &&
  r.kind !== 'site' &&
  r.kind !== 'component' &&
  (r.kind !== 'media' || r.media === 'image' || r.media === 'audio');
/** Opens a tab in the preview, and shows the preview if it was hidden or behind another panel's tab, so the press
 * always lands on what it opened. */
function openPreview(t: Parameters<typeof openTab>[0]) {
  openTab(t);
  openSide(PREVIEW);
}
function open(r: Row) {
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
async function importRow(r: Row) {
  if (!r.project) return;
  if (r.kind === 'token') return importTokens([r]);
  importing.set(keyOf(r));
  const w = here();
  try {
    // a job like any import: on the imports card while it copies, and kept there with why if it fails
    const from = r.project.id;
    const got = await w.run(() => importFromProject(r.title, () => op<{ name: string }>('import_item', { project: from, kind: r.kind, name: r.name })));
    await w.run(refresh);
    await w.run(browse);
    w.run(() => {
      if (r.kind === 'composition' || r.kind === 'asset') openTab({ kind: r.kind, name: got.name });
      tell(tr('library.copied_in', { title: r.title }));
    });
  } catch (e) {
    if (!(e as { cancelled?: boolean }).cancelled) w.run(() => tell((e as Error).message));
  } finally {
    w.run(() => importing.set(''));
  }
}
const refOf = (r: Row): Ref | null =>
  r.project || r.kind === 'skill' || r.kind === 'component'
    ? null
    : r.kind === 'example'
      ? { kind: 'example', id: r.name, label: r.title }
      : { kind: r.kind, id: r.name, label: r.title };

/** The far-right column of a row that can be seen or heard: a picture's thumbnail (a press opens it), or a filled
 * play button, which plays a sound in place and opens a video in its tab, playing. */
function RowMedia(props: { r: Row }) {
  const r = props.r;
  if (r.swatches?.length)
    return (
      <View class="h-10 w-14 flex-row overflow-hidden rounded-(--radius-sm)" testID={`swatches-${r.name}`}>
        {r.swatches.map((c) => (
          <View class="h-full flex-1" style={{ backgroundColor: c }} />
        ))}
      </View>
    );
  if (r.project) return null;
  if (r.kind === 'media' && r.media === 'image')
    return (
      <Press
        onPress={() => open(r)}
        accessibilityLabel={tr('library.view', { name: r.title })}
        class="h-10 w-14 overflow-hidden rounded-(--radius-sm) bg-muted"
        testID={`thumb-${r.name}`}
      >
        <Picture src={fileUrl(r.name)} placeholder={r.placeholder} class="h-full w-full object-cover" />
      </Press>
    );
  const sound = r.kind === 'media' && r.media === 'audio';
  if (!sound && r.kind !== 'reference') return null;
  const on = () => sound && sounding() === r.name;
  return (
    <Press
      onPress={() => {
        if (sound) return toggleSound(r.name);
        open(r);
        playing.set(true);
      }}
      accessibilityLabel={`${on() ? tr('preview.pause') : tr('preview.play')} ${r.title}`}
      class="h-10 w-10 items-center justify-center rounded-(--radius-full) bg-primary hover:bg-primary/90"
      testID={`play-${r.kind}-${r.name}`}
    >
      <Icon name={on() ? 'pause' : 'play'} size={20} tone="primary-foreground" />
    </Press>
  );
}

/** A right-click menu: a composition exports (with every composition picked with it); a project component goes online. */
const menuOf = (r: Row) => (): MenuEntry[] => {
  if (r.kind === 'component') return [{ label: tr('account.publish_menu'), onSelect: () => void startPublish(r.name, r.title) }];
  const comps = picked().includes(keyOf(r))
    ? picked()
        .filter((k) => k.startsWith('composition:'))
        .map((k) => k.slice('composition:'.length))
    : [r.name];
  return [{ label: comps.length > 1 ? tr('export.library_many', { n: comps.length }) : tr('export.library'), onSelect: () => openExport(comps) }];
};
const folderMenu = (f: { path: string; name: string }) => (): MenuEntry[] => [
  { label: tr('account.publish_folder_menu'), onSelect: () => void startPublishFolder(f.path, f.name) },
];
const hasMenu = (r: Row) => (r.kind === 'composition' || r.kind === 'component') && !r.project;
/** A row or card with its right-click menu, where it has one. */
function WithMenu(props: { r: Row; children: JSX.Element }) {
  return hasMenu(props.r) ? <RightMenu items={menuOf(props.r)}>{props.children}</RightMenu> : props.children;
}

function ItemRow(props: { r: Row }) {
  const r = props.r;
  const here = () => picked().includes(keyOf(r));
  /** Shift or ⌘: into what is picked, or out of it. */
  const add = (k: string) => picked.set(here() ? picked().filter((x) => x !== k) : [...picked(), k]);
  return (
    <WithMenu r={r}>
      <View
        onContextMenu={hasMenu(r) ? popMenu(menuOf(r)) : undefined}
        class={`flex-row items-center gap-(--space-2) rounded-(--radius-lg) pr-(--space-2) ${carried(r) ? 'bg-primary/25' : here() ? 'bg-secondary-container' : 'hover:bg-accent'}`}
        {...dragProps(r)}
        testID={`row-${r.kind}-${r.name}`}
      >
        <View
          onPress={(e) => {
            const k = keyOf(r);
            if (e.modifiers?.shift || e.modifiers?.platform) return add(k);
            // Shift or ⌘ adds the row to what is picked, or takes it away; a double click opens it
            if (e.clickCount >= 2) return open(r);
            picked.set([k]);
          }}
          role="button"
          ref={spot(`item-${r.kind}-${r.name}`, () => (keys) => (keys?.shift ? add(keyOf(r)) : picked.set([keyOf(r)])))}
          class="flex-1 flex-row items-center gap-(--space-3) rounded-(--radius-lg) py-(--space-2) pl-(--space-3)"
          accessibilityLabel={tr('library.row', { title: r.title, kind: KIND_NAME(r.kind) })}
          testID={`item-${r.kind}-${r.name}`}
        >
          <Icon name={iconOf(r)} size={20} tone={here() ? 'on-secondary-container' : 'primary'} />
          <View class="flex-1 gap-(--space-1)">
            <Text class="truncate text-(length:--type-body-medium) leading-(--type-body-medium-line) font-medium text-foreground">{r.title}</Text>
            <Text class="tabular-nums truncate text-(length:--type-body-small) leading-(--type-body-small-line) text-muted-foreground">
              {sortedDetail(r, query() || kinds().length ? `${r.folder ? r.folder + ' · ' : ''}${localDetail(r.detail)}` : localDetail(r.detail))}
            </Text>
          </View>
        </View>
        <If when={isFresh(r)}>
          <Chip label={tr('library.new')} tone="primary" size="sm" testID={`new-${r.kind}-${r.name}`} />
        </If>
        <If when={r.from}>
          <Chip label={tr('library.from', { project: r.from?.projectName ?? tr('common.another_project') })} icon="folder-input" />
        </If>
        <If when={r.usedBy?.length}>
          <Chip label={tr('library.used_by', { n: r.usedBy?.length })} icon="layers" testID={`used-${r.kind}-${r.name}`} />
        </If>
        <If when={r.good}>
          <Chip label={`${tr('common.good')} ${r.good}`} icon="thumbs-up" tone="good" />
        </If>
        <If when={r.bad}>
          <Chip label={`${tr('common.bad')} ${r.bad}`} icon="thumbs-down" tone="bad" />
        </If>
        <If when={here() && picked().length === 1 && !r.project}>
          <Picker
            icon="folder-input"
            label={tr('library.move_one', { title: r.title })}
            value={null}
            items={[{ value: '', title: tr('library.top') }, ...allFolders().map((f) => ({ value: f, title: f }))]}
            onChange={(to) => void moveRows([r], to)}
            testID={`move-${r.kind}-${r.name}`}
          />
        </If>
        {r.project ? (
          <Button
            label={importing() === keyOf(r) ? tr('library.importing') : tr('library.import')}
            icon="folder-input"
            variant="tonal"
            size="sm"
            accessibilityLabel={tr('library.copy_here', { project: r.project.name, kind: KIND_NAME(r.kind), title: r.title })}
            disabled={!!importing()}
            onPress={() => void importRow(r)}
            testID={`import-${r.kind}-${r.name}`}
          />
        ) : (
          <>
            {/* the library never edits a film itself: cite it in the conversation and say what to do with it */}
            <IconButton
              icon="at-sign"
              label={tr('library.cite', { kind: KIND_NAME(r.kind), title: r.title })}
              size="sm"
              onPress={() => cite(r)}
              testID={`cite-${r.kind}-${r.name}`}
            />
            {opens(r) ? (
              <IconButton
                icon="app-window"
                label={tr('library.open', { kind: KIND_NAME(r.kind), title: r.title })}
                size="sm"
                onPress={() => open(r)}
                testID={`open-${r.kind}-${r.name}`}
              />
            ) : null}
          </>
        )}
        <RowMedia r={r} />
      </View>
    </WithMenu>
  );
}

// ---- the library as a grid of cards (the default) or as rows: a card is a 16:9 picture of the thing (a picture's own
// file, a frame of a composition, an asset or a video) or its kind's icon, with its title and what it is under it
/** Frames asked for once per row and kept: its URL, '' when it has none. */
const frames = scoped<Record<string, string>>({});
const asked = perScope(() => new Set<string>());
function frameOf(r: Row): string {
  const w = here();
  if (r.kind === 'media' && r.media === 'image') return fileUrl(r.name);
  const k = keyOf(r);
  const got = frames()[k];
  if (got !== undefined || r.project || asked().has(k)) return got ?? '';
  if (r.kind !== 'composition' && r.kind !== 'asset' && r.kind !== 'reference') return '';
  asked().add(k);
  // rendered frames live under out/, which the server hands out as /files/
  const keep = (file?: string) => w.run(() => frames.set({ ...frames(), [k]: file ? outUrl(file) : '' }));
  // a frame part way in, where something is usually on screen
  const t = r.duration ? +(r.duration * 0.4).toFixed(2) : 1;
  (r.kind === 'reference'
    ? op<{ file: string }>('reference_frame', { reference: r.name, t })
    : op<{ file: string }[]>('still', { [r.kind]: r.name, t: [t] }).then((x) => x[0])
  )
    .then((f) => keep(f?.file))
    .catch(() => keep());
  return '';
}
/** The card's inset and the picture's corner, concentric with the card's. */
const CARD_PAD = 'space-3';
const PICTURE_RADIUS = concentric('radius-lg', CARD_PAD);
/** The narrowest a card gets before the grid drops a column. */
const CARD_MIN = 168;

function ItemCard(props: { r: Row; width: number }) {
  const r = props.r;
  const here = () => picked().includes(keyOf(r));
  const sound = r.kind === 'media' && r.media === 'audio';
  const plays = sound || r.kind === 'reference';
  const on = () => sound && sounding() === r.name;
  return (
    <WithMenu r={r}>
      <View
        onContextMenu={hasMenu(r) ? popMenu(menuOf(r)) : undefined}
        class={`gap-(--space-2) rounded-(--radius-lg) p-(--space-3) ${carried(r) ? 'bg-primary/25' : here() ? 'bg-secondary-container' : 'bg-surface-container-high hover:bg-surface-container-highest'}`}
        style={{ width: props.width }}
        {...dragProps(r)}
        testID={`card-${r.kind}-${r.name}`}
      >
        <View
          role="button"
          onPress={(e) => {
            const k = keyOf(r);
            // Shift or ⌘ adds it to what is picked
            if (e.modifiers?.shift || e.modifiers?.platform) return picked.set(here() ? picked().filter((x) => x !== k) : [...picked(), k]);
            // a press picks it (a sound plays in place); a double click opens it in a tab, as a row does
            if (e.clickCount >= 2) {
              open(r);
              if (r.kind === 'reference') playing.set(true);
              return;
            }
            picked.set([k]);
            if (sound) toggleSound(r.name);
          }}
          accessibilityLabel={
            plays ? `${on() ? tr('preview.pause') : tr('preview.play')} ${r.title}` : tr('library.open', { kind: KIND_NAME(r.kind), title: r.title })
          }
          class="items-center justify-center overflow-hidden bg-surface-container-lowest"
          style={{ aspectRatio: 16 / 9, borderRadius: PICTURE_RADIUS }}
          testID={`card-open-${r.kind}-${r.name}`}
        >
          {r.swatches?.length ? (
            <SwatchStrip colors={r.swatches} />
          ) : r.kind === 'token' ? (
            <Text
              class="tabular-nums truncate px-(--space-3) text-(length:--type-title-medium) leading-(--type-title-medium-line) text-foreground"
              style={r.type === 'fontFamily' ? { fontFamily: r.value } : undefined}
            >
              {r.type === 'fontFamily' ? 'Aa' : (r.value ?? '')}
            </Text>
          ) : frameOf(r) || r.placeholder ? (
            // a video's frame still being made: its blurred placeholder stands in meanwhile
            <Picture src={frameOf(r)} placeholder={r.placeholder} class="absolute inset-0 h-full w-full object-cover" />
          ) : (
            <Icon name={iconOf(r)} size={24} tone="muted-foreground" />
          )}
          {plays ? (
            <View class="absolute right-(--space-3) bottom-(--space-3) h-10 w-10 items-center justify-center rounded-(--radius-full) bg-primary">
              <Icon name={on() ? 'pause' : 'play'} size={20} tone="primary-foreground" />
            </View>
          ) : null}
        </View>
        <View class="flex-row items-center gap-(--space-2)">
          <Icon name={iconOf(r)} size={16} tone={here() ? 'on-secondary-container' : 'primary'} />
          <Text class="flex-1 truncate text-(length:--type-body-medium) leading-(--type-body-medium-line) font-medium text-foreground">{r.title}</Text>
          <If when={isFresh(r)}>
            <Chip label={tr('library.new')} tone="primary" size="sm" testID={`new-${r.kind}-${r.name}`} />
          </If>
          {r.project ? null : (
            <IconButton
              icon="at-sign"
              label={tr('library.cite', { kind: KIND_NAME(r.kind), title: r.title })}
              size="sm"
              onPress={() => cite(r)}
              testID={`cite-${r.kind}-${r.name}`}
            />
          )}
        </View>
        <Text class="tabular-nums truncate text-(length:--type-body-small) leading-(--type-body-small-line) text-muted-foreground">
          {sortedDetail(r, localDetail(r.detail).replace(/^[^·]+ · /, ''))}
        </Text>
        <If when={r.good || r.bad || r.project}>
          <View class="flex-row flex-wrap gap-(--space-2)">
            <If when={r.good}>
              <Chip label={`${tr('common.good')} ${r.good}`} icon="thumbs-up" tone="good" />
            </If>
            <If when={r.bad}>
              <Chip label={`${tr('common.bad')} ${r.bad}`} icon="thumbs-down" tone="bad" />
            </If>
            <If when={r.project}>
              <Button
                label={importing() === keyOf(r) ? tr('library.importing') : tr('library.import')}
                icon="folder-input"
                variant="tonal"
                size="sm"
                disabled={!!importing()}
                onPress={() => void importRow(r)}
                testID={`import-${r.kind}-${r.name}`}
              />
            </If>
          </View>
        </If>
      </View>
    </WithMenu>
  );
}

/** A token set's picture: its colours side by side, filling the card's picture. */
function SwatchStrip(props: { colors: string[] }) {
  return (
    <View class="absolute inset-0 flex-row" testID="swatch-strip">
      {props.colors.map((c) => (
        <View class="h-full flex-1" style={{ backgroundColor: c }} />
      ))}
    </View>
  );
}

/** The cards in as many columns as fit, each the same width. */
function Grid(props: { rows: Row[]; coming?: Job[] }) {
  const width = signal(0);
  const GAP = 8;
  const cols = () => Math.max(1, Math.floor((width() + GAP) / (CARD_MIN + GAP)));
  // a pixel spare, so rounding never pushes the last card of a row onto the next
  const w = () => Math.floor((width() - GAP * (cols() - 1)) / cols()) - 1;
  return (
    <View class="flex-row flex-wrap gap-(--space-3)" onLayout={bind((e) => width.set(e.bounds.size.width))} testID="library-grid">
      {/* files still coming in first, where they will land */}
      {width() ? (props.coming ?? []).map((j) => <ImportPlaceholder j={j} width={w()} radius={PICTURE_RADIUS} />) : null}
      {width() ? props.rows.map((r) => <ItemCard r={r} width={w()} />) : null}
    </View>
  );
}

/** A file still coming in, as a row in the list view: its kind, its name over how far it has got (or why it did not). */
function ImportingRow(props: { j: Job }) {
  const j = () => props.j;
  const failed = () => j().state === 'failed';
  return (
    <View
      class="flex-row items-center gap-(--space-3) rounded-(--radius-lg) bg-surface-container px-(--space-3) py-(--space-2)"
      testID={`importing-${j().name}`}
    >
      <Icon name={failed() ? 'circle-exclamation-point' : jobIcon(j())} size={20} tone={failed() ? 'bad-foreground' : 'primary'} />
      <View class="flex-1 gap-(--space-1)">
        <Text class="truncate text-(length:--type-body-medium) leading-(--type-body-medium-line) font-medium text-muted-foreground">{j().name}</Text>
        {failed() ? (
          <Text class="truncate text-(length:--type-body-small) leading-(--type-body-small-line) text-destructive">{status(j())}</Text>
        ) : (
          <LinearProgress value={() => fraction(j())} />
        )}
      </View>
      <JobActions j={j()} />
    </View>
  );
}

function citeAll(rows: Row[]) {
  rows.forEach((r) => cite(r, true));
  said(
    tr('library.quoted_n', { n: rows.length }),
    rows.map(refOf).filter((x): x is Ref => !!x),
  );
}
/** Several rows picked: cite them all in the conversation, or move them into a folder together. */
function Picked() {
  const rows = () => pickedRows().filter((r) => !r.project);
  // another project's tokens picked together come in together, asked once about the ones that clash
  const theirs = () => {
    const ts = pickedRows().filter((r) => r.project && r.kind === 'token');
    return ts.filter((r) => r.project!.id === ts[0]?.project!.id);
  };
  return (
    <>
      <If when={theirs().length > 1}>
        <View
          class="mx-(--space-2) mb-(--space-2) flex-row items-center gap-(--space-2) rounded-(--radius-lg) bg-secondary-container py-(--space-1) pr-(--space-1) pl-(--space-4)"
          testID="picked-theirs"
        >
          <Text class="flex-1 tabular-nums text-(length:--type-label-large) leading-(--type-label-large-line) font-medium text-on-secondary-container">
            {tr('library.picked', { n: theirs().length })}
          </Text>
          <Button
            label={tr('library.import_n', { n: theirs().length })}
            icon="folder-input"
            variant="tonal"
            size="sm"
            disabled={!!importing()}
            onPress={() => void importTokens(theirs())}
            testID="picked-import"
          />
          <IconButton icon="x" label={tr('library.unpick')} size="sm" onPress={() => picked.set([])} testID="picked-clear-theirs" />
        </View>
      </If>
      <If when={rows().length > 1}>
        <View
          class="mx-(--space-2) mb-(--space-2) flex-row items-center gap-(--space-2) rounded-(--radius-lg) bg-secondary-container py-(--space-1) pr-(--space-1) pl-(--space-4)"
          testID="picked-bar"
        >
          <Text class="flex-1 tabular-nums text-(length:--type-label-large) leading-(--type-label-large-line) font-medium text-on-secondary-container">
            {tr('library.picked', { n: rows().length })}
          </Text>
          <IconButton icon="at-sign" label={tr('library.cite_n', { n: rows().length })} size="sm" onPress={() => citeAll(rows())} testID="picked-cite" />
          <Picker
            icon="folder-input"
            label={tr('library.move_n', { n: rows().length })}
            value={null}
            items={[{ value: '', title: tr('library.top') }, ...allFolders().map((f) => ({ value: f, title: f }))]}
            onChange={(to) => void moveRows(rows(), to)}
            testID="picked-move"
          />
          <IconButton icon="x" label={tr('library.unpick')} size="sm" onPress={() => picked.set([])} testID="picked-clear" />
        </View>
      </If>
    </>
  );
}

const pickFiles = () => void importPicked().catch((e: Error) => tell(tr('library.import_error', { why: e.message })));
/** The other ways in, from 添加素材's arrow: files, a folder (a codebase, a Git repository or a website) linked where
 * it is, or what another project has. */
function addVia(v: string) {
  if (v === 'files') return pickFiles();
  if (v === 'folder') return linking.set(true);
  if (v === 'project') scope.set('all');
  if (v === 'token') openTokens('color', { create: true });
}

export function AssetsPane() {
  // files on their way in show where they will land: in this project's own library
  const coming = () => (scope() === 'here' ? incoming() : []);
  // what the list shows: the listing, narrowed to the kinds of 素材 picked (the server lists every 素材)
  const shown = computed(() => items().filter((r) => !media().length || !kinds().includes('asset') || (!!r.media && media().includes(r.media))));
  // a new search, filter, order or folder starts at the top, where the best matches and the first items are
  let box: ScrollRef | undefined;
  effect(() => {
    query();
    kinds();
    media();
    scope();
    folder();
    sort();
    order();
    box?.scrollTo({ y: 0, animated: false });
  });
  // a search or a filter that finds nothing says so, rather than that the project or folder is empty
  const searching = () => !!query().trim() || filtersOn() > 0;
  /** Enter in the search opens the first item found, as the palette does. */
  const openFirst = () => {
    const r = shown().find((x) => x.kind !== 'example');
    if (r) open(r);
  };
  // the guide's demo rows count with the project's
  const counts = computed(() => {
    const c = listing()?.counts;
    if (!c || !demo().length) return c;
    const out = { ...c };
    for (const r of demo()) out[r.kind] = (out[r.kind] ?? 0) + 1;
    return out;
  });
  const toggle = (k: Kind) => kinds.set(kinds().includes(k) ? kinds().filter((x) => x !== k) : [...kinds(), k]);
  const over = signal(false);
  return (
    <View
      class="flex-1 rounded-(--radius-lg)"
      // files dropped on the library come in as + brings them: by their bytes (the web) or where they are (the desktops)
      onFileDragEnter={() => over.set(true)}
      onFileDragLeave={() => over.set(false)}
      onFileDrop={(e) => {
        over.set(false);
        if (e.files.length) return void importFiles(e.files);
        void importPaths(e.uris);
      }}
      testID="library-drop"
      ref={spot('library-drop', undefined, { drop: (name, bytes) => void importBytes(name, bytes) })}
    >
      <View class="gap-(--space-2) px-(--space-4) pb-(--space-2)">
        {/* the search, and beside it what narrows it: kinds, what kind of 素材 and which projects, in one menu */}
        <View class="flex-row items-end gap-(--space-2)">
          <View class="min-w-0 flex-1">
            <TextField
              value={query()}
              onChange={query.set}
              onSubmit={openFirst}
              onEscape={() => query.set('')}
              label={tr('library.search')}
              placeholder={tr('library.search_placeholder')}
              testID="browse-search"
            />
          </View>
          <FilterMenu counts={counts()} toggle={toggle} />
        </View>
        {/* what comes in, and what goes out of what is picked: 添加素材 picks files, its arrow the other ways in */}
        <View class="flex-row flex-wrap items-center gap-(--space-2)" testID="library-actions">
          <SplitButton
            size="sm"
            label={tr('library.add_assets')}
            icon="plus"
            onPress={pickFiles}
            items={[
              { value: 'files', title: tr('library.add_files'), icon: 'plus' },
              { value: 'folder', title: tr('library.add_folder_ref'), icon: 'folder-code' },
              { value: 'project', title: tr('library.add_from_project'), icon: 'folder-input' },
              { value: 'token', title: tr('library.add_token'), icon: 'swatch-book' },
            ]}
            value=""
            onChange={addVia}
            menuLabel={tr('library.add_more')}
            align="start"
            testID="import"
            menuTestID="import-more"
          />
          <ExportPicked rows={pickedRows()} />
          <View class="flex-1" />
          <IconButton icon="clapperboard" label={tr('preview.new_composition')} onPress={() => openFormat('new')} testID="new-composition" />
          <IconButton icon="folder-plus" label={tr('library.new_folder')} onPress={() => void makeFolder()} testID="new-folder" />
        </View>
        <ActiveFilters toggle={toggle} />
      </View>
      <If when={scope() !== 'online'}>
        <Crumbs />
      </If>
      <If when={linking()}>
        <View class="flex-row items-center gap-(--space-2) px-(--space-4) pb-(--space-2)">
          <View class="flex-1">
            <TextField
              value={codePath()}
              onChange={codePath.set}
              onSubmit={linkCodebase}
              autoFocus
              label={tr('library.code_or_site')}
              placeholder={tr('library.code_or_site_placeholder')}
              testID="codebase-path"
            />
          </View>
          <Button label={tr('library.add')} icon="plus" size="sm" onPress={linkCodebase} testID="codebase-link" />
        </View>
      </If>
      <Picked />
      <ClashDialog />
      <Scroll ref={(r) => (box = r)} class="flex-1" contentClass="gap-(--space-1) px-(--space-2) pb-(--space-4)" testID="browser">
        <If when={folder() && !query() && !kinds().length}>
          <Press
            onPress={() => enter(parentOf(folder()))}
            {...dropProps(parentOf(folder()), 'up')}
            class={`flex-row items-center gap-(--space-3) rounded-(--radius-lg) px-(--space-3) py-(--space-2) ${dropFill(parentOf(folder()))}`}
            accessibilityLabel={tr('library.up')}
            testID="folder-up"
          >
            <Icon name="arrow-up" size={20} tone="muted-foreground" />
            <Text class="text-(length:--type-body-medium) leading-(--type-body-medium-line) text-muted-foreground">{tr('library.up')}</Text>
          </Press>
        </If>
        {/* the folder being named comes first, where 新建文件夹 was pressed, not wherever its name sorts */}
        {(scope() === 'online' ? [] : [...(listing()?.folders ?? [])].sort((a, b) => Number(b.path === renaming()) - Number(a.path === renaming()))).map((f) =>
          renaming() === f.path ? (
            <View class="flex-row items-center gap-(--space-3) rounded-(--radius-lg) px-(--space-3) py-(--space-1)" testID={`folder-${f.path}`}>
              <Icon name="folder" size={20} tone="primary" />
              <View class="flex-1">
                <TextField
                  value={newName()}
                  onChange={newName.set}
                  onSubmit={() => void renameFolder()}
                  onEscape={() => renaming.set(null)}
                  autoFocus
                  selectTextOnFocus
                  label={tr('library.folder_name')}
                  testID="folder-name"
                />
              </View>
            </View>
          ) : (
            // a folder's right-click menu publishes it as a bundle: its components, skills and rules together
            <RightMenu items={folderMenu(f)}>
              <View onContextMenu={popMenu(folderMenu(f))}>
                <Press
                  onPress={() => enter(f.path)}
                  {...dropProps(f.path)}
                  class={`flex-row items-center gap-(--space-3) rounded-(--radius-lg) px-(--space-3) py-(--space-2) ${dropFill(f.path)}`}
                  accessibilityLabel={tr('library.open_folder', { name: f.name })}
                  testID={`folder-${f.path}`}
                >
                  <Icon name="folder" size={20} tone="primary" />
                  <View class="flex-1">
                    <Text class="truncate text-(length:--type-body-medium) leading-(--type-body-medium-line) font-medium text-foreground">{f.name}</Text>
                  </View>
                  <Text class="text-(length:--type-body-small) leading-(--type-body-small-line) text-muted-foreground">{String(f.items)}</Text>
                </Press>
              </View>
            </RightMenu>
          ),
        )}
        {/* marks keep their richer card (the clip plays in place); everything else is a row. The rows come in once
            they have loaded, not in a cut */}
        <If when={scope() === 'online'}>
          <OnlinePane q={query} />
        </If>
        <If when={!!listing() && scope() !== 'online'}>
          <Enter class="gap-(--space-1)">
            {(() => {
              const rows = shown();
              const marks = rows
                .filter((r) => r.kind === 'example')
                .map((r) => examples().find((x) => x.id === r.name))
                .filter((e): e is Example => !!e);
              const rest = rows.filter((r) => r.kind !== 'example');
              return (
                <>
                  {marks.map((e) => (
                    <ExampleCard e={e} />
                  ))}
                  {view() === 'grid' ? (
                    <Grid rows={rest} coming={coming()} />
                  ) : (
                    <>
                      {coming().map((j) => (
                        <ImportingRow j={j} />
                      ))}
                      {rest.map((r) => (
                        <ItemRow r={r} />
                      ))}
                    </>
                  )}
                </>
              );
            })()}
          </Enter>
        </If>
        <If when={scope() !== 'online' && listing() && (searching() || !listing()!.folders.length) && !shown().length && !coming().length}>
          <Empty
            icon={searching() ? 'search' : 'folder'}
            title={
              searching()
                ? tr('library.empty.none')
                : scope() === 'shared'
                  ? tr('library.empty.shared')
                  : folder()
                    ? tr('library.empty.folder')
                    : tr('library.empty.project')
            }
            body={
              searching()
                ? tr(query() ? 'library.empty.none_body' : 'library.empty.filtered_body')
                : scope() === 'shared'
                  ? tr('library.empty.shared_body')
                  : folder()
                    ? tr('library.empty.folder_body')
                    : tr('library.empty.project_body')
            }
          />
        </If>
      </Scroll>
      {/* files or a folder dragged over: it says what letting go does */}
      <If when={over()}>
        <View
          class="absolute inset-0 items-center justify-center rounded-(--radius-lg) bg-primary/10"
          style={{ pointerEvents: 'none' }}
          testID="library-drop-hint"
        >
          <View class="max-w-80 items-center gap-(--space-2) rounded-(--radius-xl) bg-primary-container px-(--space-6) py-(--space-5) shadow-lg">
            <Icon name="download" size={24} tone="on-primary-container" />
            <Text class="text-center text-(length:--type-title-medium) leading-(--type-title-medium-line) font-medium text-on-primary-container">
              {tr('library.drop_here')}
            </Text>
            <Text class="text-center text-(length:--type-body-small) leading-(--type-body-small-line) text-on-primary-container">
              {tr('library.drop_body')}
            </Text>
          </View>
        </View>
      </If>
    </View>
  );
}
