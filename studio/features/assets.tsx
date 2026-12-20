// Assets: one browser over the library (compositions, 素材 of every kind, skills) with folders, kind chips and a search
// across every folder; + brings files in. Pointing and judging happen on the timeline under the preview.
import { computed, effect, Scroll, signal, Text, View, type JSX, type ScrollRef } from 'nsh';
import { Button as Press } from 'nsh/base';
import { Button, IconButton } from '../ui/button';
import { Chip } from '../ui/chip';
import { TextField } from '../ui/field';
import { Empty, Picture } from '../ui/surface';
import { Enter } from '../ui/motion';
import { Icon } from '../ui/icon';
import { space } from '../ui/shape';
import { Picker, SplitButton } from '../ui/select';
import type { Example } from '../api';
import { examples, playing } from '../store';
import { sounding, toggleSound } from './listen';
import { TranscribeJobs } from './transcribe-jobs';
import { openTokens } from './tokens';
import { OnlinePane } from './online';

import { spot } from '../ui/spot';
import { RightMenu } from '../ui/menu';
import { ExportPicked } from './library-export';
import { cite, citeAll, importRow, menuOf, open, openComing, opens } from './assets-actions';
import { TagButton, taggable, tagLine } from './assets-tags';
import { t as tr } from 'nsh/i18n';
import { allFolders, Crumbs, carried, dragProps, dropFill, dropProps, enter, makeFolder, moveRows, pickedRows } from './assets-folders';
import { codePath, linkCodebase, linking } from './assets-import';
import { ImportingRow, ImportPlaceholder, importBytes, importFiles, importPaths, importPicked, importPickedPhotos, incoming, type Job } from './imports';
import { ClashDialog, importTokens } from './assets-tokens';
import { liveComing } from './cloud-sync';
import { ActiveFilters, FilterMenu, filtersOn } from './assets-filters';
export { LibraryViewSwitch } from './assets-filters';
import { ExampleCard } from './assets-example';
export { ExampleCard, ExampleMedia } from './assets-example';
import {
  KIND_NAME,
  demo,
  folder,
  iconOf,
  inkOf,
  isFresh,
  keyOf,
  kinds,
  listing,
  localDetail,
  sortedDetail,
  media,
  parentOf,
  picked,
  query,
  renaming,
  scope,
  onHub,
  sort,
  order,
  type Kind,
  type Row,
  type Listing,
  view,
  importing,
  pressPick,
  shown as libraryShown,
} from './assets-library';
export { type Imported, browse, hideDemoRows, libraryRows, libraryView, localDetail, setView, showDemoRows } from './assets-library';
import { openFormat } from './format';
import { keysHere } from '../key-store';
import { phone } from './phone-mode';
import { secondPress } from './double-press';
import { togglesOne } from '../ui/held';
import { CARD_IDLE, CARD_MIN, FolderTile, PICTURE_RADIUS, ROW_IDLE, TileCard, TileRow, type Tap } from './library-tile';
import { CoverContent, frameOf } from './library-cover';
import { CardList } from './card-list';
import { LibraryCell, libraryItemSelected, LibrarySelection } from './library-selection';

/** Bytes as base64, a chunk at a time (a long argument list would overflow the stack). */
// ---- the library as one browser, like After Effects' Project panel: folders, then everything filed in them, of every
// kind. A click selects, a double click opens it in a tab; search and the kind chips look in every folder below.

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
  if (r.missing) return <Chip label={tr('missing.badge')} icon="unlink" tone="bad" size="sm" testID={`missing-chip-${r.name}`} />;
  // in the cloud: a picture is not fetched for its thumbnail; a sound still plays (and comes) when pressed
  if (r.cloud && r.media !== 'audio') return <Chip label={tr('library.in_cloud')} icon="cloud-download" size="sm" testID={`cloud-chip-${r.name}`} />;
  if (r.kind === 'media' && r.media === 'image')
    return (
      <Press
        onPress={() => open(r)}
        accessibilityLabel={tr('library.view', { name: r.title })}
        class="h-10 w-14 overflow-hidden rounded-(--radius-sm) bg-muted"
        testID={`thumb-${r.name}`}
      >
        <Picture src={frameOf(r)} placeholder={r.placeholder} class="h-full w-full object-cover" />
      </Press>
    );
  const sound = r.kind === 'media' && r.media === 'audio';
  if (!sound && r.kind !== 'reference') return null;
  const on = () => sound && sounding() === r.name;
  const play = (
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
  // a sound in the cloud says so beside its play button
  return r.cloud ? (
    <View class="flex-row items-center gap-(--space-2)">
      <Chip label={tr('library.in_cloud')} icon="cloud-download" size="sm" testID={`cloud-chip-${r.name}`} />
      {play}
    </View>
  ) : (
    play
  );
}

/** Whether a press on a row or card is the second of a double click on it, or on a touch screen of a double tap, which
 * opens it as the open button does: a tap reports one click however quick the next, so the presses are counted here
 * too (a press from the keyboard is no click). */
/** Shift, ⌘ or Ctrl held: the press changes what is picked, and never opens. */
const held = (e: Tap) => !!e.modifiers?.shift || togglesOne(e.modifiers);
const twice = (e: Tap, k: string) => e.clickCount > 0 && (secondPress(`library:${k}`) || e.clickCount >= 2);

/** A row or card with its menu: a right click on the desktops and the web, a held finger on a touch screen. */
function WithMenu(props: { r: Row; children: JSX.Element }) {
  return (
    <RightMenu items={menuOf(props.r)} onControlClick={(keys) => pressPick(props.r, keys)}>
      {props.children}
    </RightMenu>
  );
}

function ItemRow(props: { r: Row }) {
  const r = props.r;
  const selected = libraryItemSelected(keyOf(r));
  return (
    <WithMenu r={r}>
      <TileRow
        fill={carried(r) ? 'bg-primary/25' : selected() ? 'bg-secondary-container' : ROW_IDLE}
        selected={selected()}
        hold={dragProps(r)}
        testID={`row-${r.kind}-${r.name}`}
        onPress={(e) => {
          // Shift picks the rows from the last one clicked to this one, ⌘/Ctrl adds it or takes it out; a double click
          // (a double tap) opens it
          if (held(e)) return pressPick(r, e.modifiers);
          if (twice(e, keyOf(r))) return open(r);
          pressPick(r, undefined);
        }}
        pressRef={spot(`item-${r.kind}-${r.name}`, () => (keys) => pressPick(r, keys))}
        label={tr('library.row', {
          title: r.title,
          kind: KIND_NAME(r.kind),
        })}
        pressTestID={`item-${r.kind}-${r.name}`}
        icon={iconOf(r)}
        tone={selected() ? 'on-secondary-container' : inkOf(r)}
        title={r.title}
        detail={sortedDetail(r, query() || kinds().length ? `${r.folder ? r.folder + ' · ' : ''}${localDetail(r.detail)}` : localDetail(r.detail))}
        sub={taggable(r) && r.tags.length ? tagLine(r) : undefined}
        subTestID={`tagline-${r.kind}-${r.name}`}
      >
        <If when={isFresh(r)}>
          <Chip label={tr('library.new')} tone="primary" size="sm" testID={`new-${r.kind}-${r.name}`} />
        </If>
        <If when={r.usedBy?.length}>
          <Chip label={tr('library.used_by', { n: r.usedBy!.length })} icon="layers" testID={`used-${r.kind}-${r.name}`} />
        </If>
        <If when={r.good}>
          <Chip label={`${tr('common.good')} ${r.good}`} icon="thumbs-up" tone="good" />
        </If>
        <If when={r.bad}>
          <Chip label={`${tr('common.bad')} ${r.bad}`} icon="thumbs-down" tone="bad" />
        </If>
        <If when={picked().length === 1 && picked().includes(keyOf(r)) && !r.project && !r.inline}>
          <Picker
            icon="folder-input"
            label={tr('library.move_one', { title: r.title })}
            value={null}
            items={[{ value: '', title: tr('library.top') }, ...allFolders().map((f) => ({ value: f, title: f }))]}
            onChange={(to) => void moveRows([r], to)}
            testID={`move-${r.kind}-${r.name}`}
          />
          <If when={taggable(r)}>
            <TagButton rows={[r]} id={`${r.kind}-${r.name}`} label={tr('library.tags.edit_one', { title: r.title })} />
          </If>
        </If>
        {r.project ? (
          <Button
            label={importing() === keyOf(r) ? tr('library.importing') : tr('library.import')}
            icon="folder-input"
            variant="tonal"
            size="sm"
            accessibilityLabel={tr('library.copy_here', {
              project: r.project.name,
              kind: KIND_NAME(r.kind),
              title: r.title,
            })}
            disabled={!!importing()}
            onPress={() => void importRow(r)}
            testID={`import-${r.kind}-${r.name}`}
          />
        ) : (
          <>
            {/* the library never edits a film itself: cite it in the conversation and say what to do with it */}
            <IconButton
              icon="at-sign"
              label={tr('library.cite', {
                kind: KIND_NAME(r.kind),
                title: r.title,
              })}
              size="sm"
              onPress={() => cite(r)}
              testID={`cite-${r.kind}-${r.name}`}
            />
            {opens(r) ? (
              <IconButton
                icon="app-window"
                label={tr('library.open', {
                  kind: KIND_NAME(r.kind),
                  title: r.title,
                })}
                size="sm"
                onPress={() => open(r)}
                testID={`open-${r.kind}-${r.name}`}
              />
            ) : null}
          </>
        )}
        <RowMedia r={r} />
      </TileRow>
    </WithMenu>
  );
}

// ---- the library as a grid of cards (the default) or as rows: a card is a 16:9 picture of the thing (a picture's own
// file, a frame of a composition, an asset or a video) or its kind's icon, with its title and what it is under it

function ItemCard(props: { r: Row; width: number }) {
  const r = props.r;
  const selected = libraryItemSelected(keyOf(r));
  const sound = r.kind === 'media' && r.media === 'audio' && !r.missing;
  const plays = sound || (r.kind === 'reference' && !r.missing);
  const on = () => sound && sounding() === r.name;
  /** A press anywhere on the card picks it, a double click (or a single tap on a phone) opens it in preview; on its
   * cover a sound also plays in place. */
  const press = (e: Tap, cover: boolean) => {
    // Shift picks the cards from the last one clicked to this one, ⌘/Ctrl adds it or takes it out
    if (held(e)) return pressPick(r, e.modifiers);
    if (twice(e, keyOf(r)) || (phone() && !sound && opens(r))) {
      open(r);
      if (r.kind === 'reference') playing.set(true);
      return;
    }
    pressPick(r, undefined);
    if (sound && cover) toggleSound(r.name);
  };
  return (
    <WithMenu r={r}>
      <TileCard
        fill={carried(r) ? 'bg-primary/25' : selected() ? 'bg-secondary-container' : CARD_IDLE}
        width={props.width}
        selected={selected()}
        hold={dragProps(r)}
        testID={`card-${r.kind}-${r.name}`}
        onPress={(e) => press(e, false)}
        label={tr('library.row', { title: r.title, kind: KIND_NAME(r.kind) })}
        icon={iconOf(r)}
        tone={selected() ? 'on-secondary-container' : inkOf(r)}
        title={r.title}
        detail={sortedDetail(r, localDetail(r.detail).replace(/^[^·]+ · /, ''))}
        sub={taggable(r) && r.tags.length ? tagLine(r) : undefined}
        subTestID={`tagline-${r.kind}-${r.name}`}
        cover={
          <View
            role="button"
            onPress={(e) => press(e, true)}
            accessibilityLabel={
              plays
                ? `${on() ? tr('preview.pause') : tr('preview.play')} ${r.title}`
                : tr('library.open', {
                    kind: KIND_NAME(r.kind),
                    title: r.title,
                  })
            }
            class="items-center justify-center overflow-hidden bg-surface-container-lowest"
            style={{ aspectRatio: 16 / 9, borderRadius: PICTURE_RADIUS }}
            testID={`card-open-${r.kind}-${r.name}`}
          >
            <CoverContent r={r} />
            {plays ? (
              <View class="absolute right-(--space-3) bottom-(--space-3) h-10 w-10 items-center justify-center rounded-(--radius-full) bg-primary">
                <Icon name={on() ? 'pause' : 'play'} size={20} tone="primary-foreground" />
              </View>
            ) : null}
          </View>
        }
        actions={
          <>
            <If when={isFresh(r)}>
              <Chip label={tr('library.new')} tone="primary" size="sm" testID={`new-${r.kind}-${r.name}`} />
            </If>
            {r.project ? null : (
              <>
                <IconButton
                  icon="at-sign"
                  label={tr('library.cite', {
                    kind: KIND_NAME(r.kind),
                    title: r.title,
                  })}
                  size="sm"
                  onPress={() => cite(r)}
                  testID={`cite-${r.kind}-${r.name}`}
                />
                {/* as on a row: what has a tab opens in it with one press, not only a double click */}
                {opens(r) ? (
                  <IconButton
                    icon="app-window"
                    label={tr('library.open', {
                      kind: KIND_NAME(r.kind),
                      title: r.title,
                    })}
                    size="sm"
                    onPress={() => {
                      open(r);
                      if (r.kind === 'reference') playing.set(true);
                    }}
                    testID={`open-${r.kind}-${r.name}`}
                  />
                ) : null}
              </>
            )}
          </>
        }
        footer={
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
        }
      />
    </WithMenu>
  );
}

type Folder = Listing['folders'][number];

/** What the grid lays out: folders first, as in the list; then files still coming in, where they will land; then the
 * items. */
type Tile = { folder: Folder } | { job: Job } | { row: Row };
const tileKey = (t: Tile) => ('folder' in t ? `folder:${t.folder.path}` : 'job' in t ? `job:${t.job.id}` : keyOf(t.row));
// an import is kept by its job while it comes, so its bar glides on instead of being made again at every step
const tileSame = (t: Tile) => ('folder' in t ? t.folder : 'job' in t ? `job:${t.job.id}` : t.row);

/** The cards in as many columns as fit, each the same width: only those near the screen are made. */
function Grid(props: { rows: Row[]; folders: Folder[]; coming: Job[] }) {
  const tiles = computed((): Tile[] => [
    ...props.folders.map((folder) => ({ folder })),
    ...props.coming.map((job) => ({ job })),
    ...props.rows.map((row) => ({ row })),
  ]);
  return (
    <CardList
      items={tiles()}
      keyOf={tileKey}
      same={tileSame}
      min={CARD_MIN}
      // a 16:9 picture, the title, what it is and a chip under it
      height={(w) => Math.round(((w - 16) * 9) / 16) + 76}
      testID="library-grid"
      card={(t, w) => {
        const now = t();
        if ('folder' in now)
          return (
            <LibraryCell width={w()}>
              <FolderTile f={now.folder} grid width={w()} />
            </LibraryCell>
          );
        if ('job' in now) {
          const j = () => (t() as { job: Job }).job;
          return (
            <LibraryCell width={w()}>
              <ImportPlaceholder j={j()} width={w()} radius={PICTURE_RADIUS} onPress={j().path ? () => openComing(j()) : undefined} />
            </LibraryCell>
          );
        }
        return (
          <LibraryCell item={keyOf(now.row)} width={w()}>
            <ItemCard r={now.row} width={w()} />
          </LibraryCell>
        );
      }}
    />
  );
}

/** The items as rows, under the folders and the files coming in: only those near the screen are made. */
function Rows(props: { rows: Row[] }) {
  return (
    <CardList
      items={props.rows}
      keyOf={keyOf}
      min={0}
      gap={2}
      height={() => 56}
      testID="library-rows"
      card={(r) => (
        <LibraryCell item={keyOf(r())}>
          <ItemRow r={r()} />
        </LibraryCell>
      )}
    />
  );
}

/** Several rows picked: cite them all in the conversation, or move them into a folder together. */
function Picked(props: { onHeight: (height: number) => void }) {
  const rows = () => pickedRows().filter((r) => !r.project);
  // another project's tokens picked together come in together, asked once about the ones that clash
  const theirs = () => {
    const ts = pickedRows().filter((r) => r.project && r.kind === 'token');
    return ts.filter((r) => r.project!.id === ts[0]?.project!.id);
  };
  return (
    <View
      class="absolute right-(--space-3) bottom-(--space-3) left-(--space-3) gap-(--space-2)"
      style={{ pointerEvents: 'box-none' }}
      onLayout={(e) => props.onHeight(e.bounds.size.height)}
    >
      <If when={theirs().length > 1}>
        <View
          class="flex-row items-center gap-(--space-2) rounded-(--radius-lg) bg-secondary-container py-(--space-1) pr-(--space-1) pl-(--space-4) shadow-md"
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
          class="flex-row items-center gap-(--space-2) rounded-(--radius-lg) bg-secondary-container py-(--space-1) pr-(--space-1) pl-(--space-4) shadow-md"
          testID="picked-bar"
        >
          <Text class="flex-1 tabular-nums text-(length:--type-label-large) leading-(--type-label-large-line) font-medium text-on-secondary-container">
            {tr('library.picked', { n: rows().length })}
          </Text>
          <IconButton icon="at-sign" label={tr('library.cite_n', { n: rows().length })} size="sm" onPress={() => citeAll(rows())} testID="picked-cite" />
          <If when={rows().every((r) => !r.inline)}>
            <Picker
              icon="folder-input"
              label={tr('library.move_n', { n: rows().length })}
              value={null}
              items={[{ value: '', title: tr('library.top') }, ...allFolders().map((f) => ({ value: f, title: f }))]}
              onChange={(to) => void moveRows(rows(), to)}
              testID="picked-move"
            />
          </If>
          <If when={rows().every(taggable)}>
            <TagButton rows={rows()} id="picked" label={tr('library.tags.edit_n', { n: rows().length })} />
          </If>
          <IconButton icon="x" label={tr('library.unpick')} size="sm" onPress={() => picked.set([])} testID="picked-clear" />
        </View>
      </If>
    </View>
  );
}

/** The other ways in, from 添加素材's arrow: photos (on a phone), files, a folder (a codebase, a Git repository or a
 * website) linked where it is, or what another project has. */
function addVia(v: string) {
  if (v === 'photos') return void importPickedPhotos();
  if (v === 'files') return void importPicked();
  if (v === 'folder') return linking.set(true);
  if (v === 'project') scope.set('all');
  if (v === 'token') openTokens('color', { create: true });
}

export function AssetsPane() {
  // files on their way in show where they will land: in this project's own library
  const coming = () => (scope() === 'here' ? [...incoming(), ...liveComing()] : []);
  // what the list shows: the listing, narrowed to the kinds of 素材 picked (the server lists every 素材)
  const shown = computed(libraryShown);
  // marks keep their richer card (the clip plays in place); everything else is a card or a row, made only near the
  // screen. The rows come in once they have loaded, not in a cut
  const marks = computed(() =>
    shown()
      .filter((r) => r.kind === 'example')
      .map((r) => examples().find((x) => x.id === r.name))
      .filter((e): e is Example => !!e),
  );
  const rest = computed(() => shown().filter((r) => r.kind !== 'example'));
  // a new search, filter, order or folder starts at the top, where the best matches and the first items are
  let box: ScrollRef | undefined;
  // Keep the last row reachable above the actions and in place when a selection at the bottom is cleared.
  const pickedHeight = signal(0);
  const marquee: { cancel?: () => void } = {};
  let scrollY = 0;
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
  // 在线 asks the Hub for what was typed on Enter, and for everything again once the field is cleared
  const online = signal(query().trim());
  effect(() => {
    if (!query().trim()) online.set('');
  });
  const submit = () => (onHub() ? online.set(query().trim()) : openFirst());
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
  // the folder being named comes first, where 新建文件夹 was pressed, not wherever its name sorts
  const folders = () => (onHub() ? [] : [...(listing()?.folders ?? [])].sort((a, b) => Number(b.path === renaming()) - Number(a.path === renaming())));
  // the search, what comes in and where the list is. On a phone they scroll away with the list, so the little height
  // under the stage goes to what is in the library; at the top of the project there is no name to show (the window
  // and the 工程 menu have it), only a folder's way back
  const top = () => (
    <>
      <View class="gap-(--space-2) px-(--space-4) pb-(--space-2)">
        {/* the search, and beside it what narrows it: kinds, what kind of 素材 and which projects, in one menu */}
        <View class="flex-row items-end gap-(--space-2)">
          <View class="min-w-0 flex-1">
            <TextField
              value={query()}
              onChange={query.set}
              onSubmit={submit}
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
            onPress={() => void (phone() ? importPickedPhotos() : importPicked())}
            items={[
              ...(phone() ? [{ value: 'photos', title: tr('library.add_photos'), icon: 'image' as const }] : []),
              { value: 'files', title: tr('library.add_files'), icon: 'plus' },
              {
                value: 'folder',
                title: tr('library.add_folder_ref'),
                icon: 'folder-code',
              },
              {
                value: 'project',
                title: tr('library.add_from_project'),
                icon: 'folder-input',
              },
              {
                value: 'token',
                title: tr('library.add_token'),
                icon: 'swatch-book',
              },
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
          <IconButton
            icon="layers-plus"
            label={tr('preview.new_composition')}
            hint={
              keysHere('new-composition') ? tr('preview.with_keys', { label: tr('preview.new_composition'), keys: keysHere('new-composition') }) : undefined
            }
            onPress={() => openFormat('new')}
            testID="new-composition"
          />
          <IconButton icon="folder-plus" label={tr('library.new_folder')} onPress={() => void makeFolder()} testID="new-folder" />
        </View>
        <ActiveFilters toggle={toggle} />
      </View>
      <TranscribeJobs />
      {/* the way back out of a folder; at the top there is nothing to show: the project's name is the window's, and its
        settings are the 工程 menu's (project-settings.tsx) */}
      <If when={!onHub() && !!folder()}>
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
    </>
  );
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
      ref={spot('library-drop', undefined, {
        drop: (name, bytes) => void importBytes(name, bytes),
      })}
    >
      <If when={!phone()}>{top()}</If>
      <ClashDialog />
      <Scroll
        ref={(r) => (box = r)}
        onScroll={(e) => {
          if (scrollY !== e.offset.y) marquee.cancel?.();
          scrollY = e.offset.y;
        }}
        class="flex-1"
        contentClass="grow gap-(--space-1) px-(--space-2)"
        contentStyle={{ paddingBottom: space('space-4') + pickedHeight() }}
        testID="browser"
      >
        <If when={phone()}>
          <View class="-mx-(--space-2) pt-(--space-3)">{top()}</View>
        </If>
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
        {/* in the list, folders are rows above the items; in the grid, cards before them */}
        {view() === 'grid' ? null : folders().map((f) => <FolderTile f={f} />)}
        <If when={scope() === 'online'}>
          <OnlinePane q={online} limit={60} />
        </If>
        {/* 云端: what one published, or an organization of theirs */}
        <If when={scope() === 'cloud'}>
          <OnlinePane q={online} limit={60} mine />
        </If>
        <If when={!!listing() && !onHub() && !!(shown().length || folders().length || coming().length)}>
          <Enter class="grow gap-(--space-1)">
            {marks().map((e) => (
              <ExampleCard e={e} />
            ))}
            <If
              when={view() === 'grid'}
              else={
                <>
                  <Each of={coming()} key={(j: Job) => j.id}>
                    {(j: () => Job) => <ImportingRow j={j()} onPress={j().path ? () => openComing(j()) : undefined} />}
                  </Each>
                  <LibrarySelection viewport={() => box} scroll={marquee}>
                    <Rows rows={rest()} />
                  </LibrarySelection>
                </>
              }
            >
              <LibrarySelection viewport={() => box} scroll={marquee}>
                <Grid rows={rest()} folders={folders()} coming={coming()} />
              </LibrarySelection>
            </If>
          </Enter>
        </If>
        <If when={!onHub() && listing() && (searching() || !listing()!.folders.length) && !shown().length && !coming().length}>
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
      <Picked
        onHeight={(height) => {
          if (height > pickedHeight()) pickedHeight.set(height);
        }}
      />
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
