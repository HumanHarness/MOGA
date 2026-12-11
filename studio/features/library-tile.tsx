// One look for everything the library lists: a row (the list view) and a card (the grid view), shared by items and
// folders, so a folder sits among the rest as one of them, with the same height, icon, type, fills and cover.
import { cleanup, Text, View, type JSX, type ViewRef } from 'nsh';
import { t as tr } from 'nsh/i18n';
import { TextField } from '../ui/field';
import { Icon, type IconName, type Tone } from '../ui/icon';
import { concentric } from '../ui/shape';
import { popMenu, RightMenu, type MenuOpener } from '../ui/menu';
import { folderMenu } from './assets-actions';
import { dropFill, dropProps, enter, renameFolder } from './assets-folders';
import { newName, renaming } from './assets-library';

/** What a press on a row or card says: a double click, and Shift, ⌘ or Ctrl held. */
export type Tap = {
  clickCount: number;
  modifiers?: { shift?: boolean; platform?: boolean; control?: boolean };
};

/** A row's or card's fill when it is neither picked nor carried. */
export const ROW_IDLE = 'hover:bg-accent';
export const CARD_IDLE = 'bg-surface-container-high hover:bg-surface-container-highest';

/** The narrowest a card gets before a grid drops a column. */
export const CARD_MIN = 168;

/** The card's inset and the picture's corner, concentric with the card's. */
export const CARD_PAD = 'space-3';
export const PICTURE_RADIUS = concentric('radius-lg', CARD_PAD);

const TITLE = 'truncate text-(length:--type-body-medium) leading-(--type-body-medium-line) font-medium text-foreground';
const DETAIL = 'tabular-nums truncate text-(length:--type-body-small) leading-(--type-body-small-line) text-muted-foreground';

/** A row of the list: its kind's icon, title and what it is, pressed as one; what it carries (chips, buttons, its
 * thumbnail) at its end. */
export function TileRow(props: {
  fill: string;
  selected?: boolean;
  onContextMenu?: ReturnType<typeof popMenu>;
  /** Drag or drop handlers for the whole row. */
  hold?: object;
  testID?: string;
  onPress: (e: Tap) => void;
  pressRef?: (v: ViewRef) => void;
  label: string;
  pressTestID: string;
  icon: IconName;
  tone: Tone;
  title: string;
  detail: string;
  /** A third, quieter line under the detail (its tags), when it has one. */
  sub?: string;
  subTestID?: string;
  /** In place of the title and detail: a field to name it. */
  naming?: JSX.Element;
  children?: JSX.Element;
}) {
  // read once: each read of a prop holding markup makes it anew
  const naming = props.naming;
  return (
    <View
      onContextMenu={props.onContextMenu}
      class={`flex-row items-center gap-(--space-2) rounded-(--radius-lg) pr-(--space-2) ${props.fill}`}
      {...(props.hold ?? {})}
      testID={props.testID}
    >
      {naming ? (
        // a field is never inside the pressable part: a button holds no text field
        <View class="flex-1 flex-row items-center gap-(--space-3) py-(--space-2) pl-(--space-3)" testID={props.pressTestID}>
          <Icon name={props.icon} size={20} tone={props.tone} />
          {naming}
        </View>
      ) : (
        <View
          onPress={(e) => props.onPress(e)}
          role="button"
          ref={props.pressRef}
          class="flex-1 flex-row items-center gap-(--space-3) rounded-(--radius-lg) py-(--space-2) pl-(--space-3)"
          accessibilityState={{ selected: props.selected }}
          accessibilityLabel={props.label}
          testID={props.pressTestID}
        >
          <Icon name={props.icon} size={20} tone={props.tone} />
          <View class="flex-1 gap-(--space-1)">
            <Text class={TITLE}>{props.title}</Text>
            <Text class={DETAIL}>{props.detail}</Text>
            {props.sub ? (
              <Text class={DETAIL} testID={props.subTestID}>
                {props.sub}
              </Text>
            ) : null}
          </View>
        </View>
      )}
      {props.children}
    </View>
  );
}

/** A card of the grid: a 16:9 cover, then its kind's icon and title with its buttons, what it is, and a footer. A card
 * given `onPress` is pressed whole; otherwise its cover is the press. */
export function TileCard(props: {
  fill: string;
  selected?: boolean;
  onContextMenu?: ReturnType<typeof popMenu>;
  /** A held finger (or press) on a card pressed whole: its menu (ui/menu's menuOpener). */
  onLongPress?: MenuOpener['hold'];
  width: number;
  hold?: object;
  testID: string;
  onPress?: (e: Tap) => void;
  label?: string;
  cover: JSX.Element;
  icon: IconName;
  tone: Tone;
  title: string;
  detail: string;
  /** A third, quieter line under the detail (its tags), when it has one. */
  sub?: string;
  subTestID?: string;
  naming?: JSX.Element;
  actions?: JSX.Element;
  footer?: JSX.Element;
}) {
  return (
    <View
      onContextMenu={props.onContextMenu}
      class={`gap-(--space-2) rounded-(--radius-lg) p-(--space-3) ${props.fill}`}
      style={{ width: props.width }}
      {...(props.hold ?? {})}
      onPress={props.onPress ? (e) => props.onPress!(e) : undefined}
      onLongPress={props.onLongPress}
      role={props.onPress ? 'button' : undefined}
      accessibilityState={{ selected: props.selected }}
      accessibilityLabel={props.onPress ? props.label : undefined}
      testID={props.testID}
    >
      {props.cover}
      {/* as tall as its small icon buttons, so a card without them (a folder) is the same height */}
      <View class="min-h-8 flex-row items-center gap-(--space-2)">
        <Icon name={props.icon} size={16} tone={props.tone} />
        {props.naming ?? <Text class={`flex-1 ${TITLE}`}>{props.title}</Text>}
        {props.actions}
      </View>
      <Text class={DETAIL}>{props.detail}</Text>
      {props.sub ? (
        <Text class={DETAIL} testID={props.subTestID}>
          {props.sub}
        </Text>
      ) : null}
      {props.footer}
    </View>
  );
}

/** A cover with nothing to picture: the kind's icon on the card's lowest tone. */
export function IconCover(props: { icon: IconName; tone: Tone; testID?: string }) {
  return (
    <View
      class="items-center justify-center overflow-hidden bg-surface-container-lowest"
      style={{ aspectRatio: 16 / 9, borderRadius: PICTURE_RADIUS }}
      testID={props.testID}
    >
      <Icon name={props.icon} size={24} tone={props.tone} />
    </View>
  );
}

type Folder = { path: string; name: string; items: number };

/** The field a new or renamed folder's name is typed in. */
/** The field a folder's name is typed in. Leaving it (a click anywhere else) keeps what was typed, as Enter does; a
 * blur because the list drew the folder again (the field goes, and the new one takes the focus) is not leaving it. */
function FolderName() {
  let gone = false;
  cleanup(() => (gone = true));
  return (
    <View class="flex-1">
      <TextField
        value={newName()}
        onChange={newName.set}
        onSubmit={() => void renameFolder()}
        onBlur={() => void setTimeout(() => gone || void renameFolder(), 0)}
        onEscape={() => renaming.set(null)}
        autoFocus
        selectTextOnFocus
        label={tr('library.folder_name')}
        testID="folder-name"
      />
    </View>
  );
}

/** A folder among the items: a press goes in, a drag let go over it files what is dragged there, and its right-click
 * menu opens, renames, moves, publishes (as a bundle: its components, skills and rules together) or removes it. */
export function FolderTile(props: { f: Folder; grid?: boolean; width?: number }) {
  const f = props.f;
  const detail = tr('library.folder_detail', { n: f.items });
  const go = () => enter(f.path);
  const label = tr('library.open_folder', { name: f.name });
  /** The folder as it shows, or (being named) with the field its name is typed in. */
  const tile = (naming: boolean) =>
    props.grid ? (
      <TileCard
        fill={naming ? CARD_IDLE : dropFill(f.path, CARD_IDLE)}
        width={props.width ?? 0}
        hold={naming ? undefined : dropProps(f.path)}
        testID={naming ? 'folder-naming' : `folder-${f.path}`}
        onPress={naming ? undefined : go}
        label={label}
        cover={<IconCover icon="folder" tone="primary" testID={`folder-cover-${f.path}`} />}
        icon="folder"
        tone="primary"
        title={f.name}
        detail={detail.replace(/^[^·]+ · /, '')}
        naming={naming ? <FolderName /> : undefined}
      />
    ) : (
      <TileRow
        fill={naming ? '' : dropFill(f.path, ROW_IDLE)}
        hold={naming ? undefined : dropProps(f.path)}
        onPress={go}
        label={label}
        pressTestID={naming ? 'folder-naming' : `folder-${f.path}`}
        icon="folder"
        tone="primary"
        title={f.name}
        detail={detail}
        naming={naming ? <FolderName /> : undefined}
      />
    );
  // while its name is typed, a right click is the field's
  return renaming() === f.path ? tile(true) : <RightMenu items={folderMenu(f)}>{tile(false)}</RightMenu>;
}
