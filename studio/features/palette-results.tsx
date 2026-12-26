// What the palette found, as the library shows things: a grid of cards with their pictures (the default), or rows with
// the picture at their end. Cards and rows are the library's own (library-tile.tsx, library-cover.tsx); an element's
// picture is cut from a frame of its composition (element-cover.tsx). A picture is drawn only once its card comes near
// the part of the list on screen, then ahead of other background work (a person is waiting on it), and a frame asked
// for once is kept, so typing never waits on pictures. The arrows move in two directions in the grid: across a row, and up and down a column
// within a kind's group of cards. Each card and row carries the quote button (引用到对话, as Shift+Enter does: shown while
// hovered or highlighted, always on a touch screen) and a menu on a right click or a held finger.
import { cleanup, computed, effect, Image, Scroll, signal, Text, untracked, View, type ImageAsset, type JSX, type ViewRef } from 'nsh';
import { t as tr } from 'nsh/i18n';
import { KeyCap } from '../ui/keycap';
import { Icon, type IconName, type Tone } from '../ui/icon';
import { IconButton } from '../ui/button';
import { menuOpener, RightMenu, type MenuEntries } from '../ui/menu';
import { TOUCH } from '../ui/touch';
import { LOOK } from '../ui/labels';
import { bind } from '../scope';
import { iconOf, inkOf, type Chip as Shown, type Row } from './assets-library';
import { lookOfHit } from './labels';
import type { ElementHit } from '../../core/element-search.ts';
import { CARD_IDLE, CARD_MIN, IconCover, PICTURE_RADIUS, TileCard } from './library-tile';
import { Picture } from '../ui/surface';
import type { Ref } from '../api';
import { Cover, frameKey, Thumb, wantSoon } from './library-cover';
import { ElementCover, elementFrameKey, ElementThumb } from './element-cover';
import { SaidCover, saidFrameKey, SaidThumb } from './said-cover';
import type { SaidMoment } from '../../core/element-search.ts';
import { SoundCover } from './palette-sound-cover';

/** An element as the search operation finds it (search kind element). */
export type El = Pick<ElementHit, 'composition' | 'id' | 'name' | 'type' | 'in' | 'file' | 'time' | 'text' | 'shows' | 'group' | 'clip'> & { at?: number };
/** What the chips narrow by: the library's kinds, elements, moments by what is said in them, effects to add and feedback. */
export type ChipKind = Shown | 'element' | 'said' | 'effect' | 'feedback';
export type Entry = {
  key: string;
  chip: ChipKind;
  title: string;
  detail: string;
  fields: string[];
  row?: Row;
  el?: El;
  /** A moment found by what is said in it (palette-said.tsx): its ref (lookup) and where it is. */
  said?: { ref: string; moment: SaidMoment };
  /** Feedback already given (a comment, a good or bad example), as @ in the chat offers it: what it names, its icon and
   * colour, and the frame saved with it. */
  ref?: Ref;
  icon?: IconName;
  ink?: Tone;
  thumb?: string;
  /** An effect preset's id (core/effect-presets.ts): Enter adds it to the layers picked (palette-effects.ts). */
  effect?: string;
  /** A picture shipped with the Studio for its cover (an effect's before and after). */
  preview?: ImageAsset;
  /** Sounds shipped with the Studio for its cover (a sound effect's test sound as it is and with it): their addresses. */
  sound?: { effect: string; original: string };
};
export type Group = ChipKind | 'open' | 'recent' | 'now';
export type Item = { entry: Entry; group: Group };
export type Layout = 'grid' | 'list';

/** An entry's icon and its colour: a library row's as the library draws it, an element's as the timeline draws its track. */
export const iconOfEntry = (e: Entry): IconName => (e.icon ? e.icon : e.row ? iconOf(e.row) : e.said ? 'captions' : lookOfHit(e.el).icon);
/** A moment's colour: a text track's, as its captions are drawn on the timeline. */
export const saidInk = (): Tone => LOOK[lookOfHit({ type: 'text' }).label].ink;
export const inkOfEntry = (e: Entry): Tone => (e.ink ? e.ink : e.row ? inkOf(e.row) : e.said ? saidInk() : LOOK[lookOfHit(e.el).label].ink);

/** The key an entry's picture is kept under while it is made: none for what has no picture to make, or one in another
 * project. */
const soonKeyOf = (e: Entry) => (e.el ? elementFrameKey(e.el) : e.said ? saidFrameKey(e.said.moment) : e.row && !e.row.project ? frameKey(e.row) : null);

/** The gap between cards (--space-3), as the library's grid has it. */
const GAP = 8;
/** How far beyond what is on screen a card counts as near enough to draw its picture. */
const NEAR = 240;

// ---- moving the highlight
/** The lines the items are drawn in: a group's cards in rows of `cols` (one per line in the list), each group anew. */
export function linesOf(items: Item[], cols: number): number[][] {
  const lines: number[][] = [];
  items.forEach((it, i) => {
    const last = lines[lines.length - 1];
    const sameGroup = i > 0 && items[i - 1]!.group === it.group;
    if (last && sameGroup && last.length < cols) last.push(i);
    else lines.push([i]);
  });
  return lines;
}
/** Where an arrow takes the highlight from `i`: in a list up and down go round; in a grid left and right step along,
 * up and down go to the line above or below, to the same column or the last card of a shorter line, and stop at the
 * ends. */
export function step(items: Item[], cols: number, i: number, key: 'up' | 'down' | 'left' | 'right'): number {
  const n = items.length;
  if (!n) return 0;
  if (cols <= 1) return key === 'up' ? (i - 1 + n) % n : key === 'down' ? (i + 1) % n : i;
  if (key === 'left') return Math.max(0, i - 1);
  if (key === 'right') return Math.min(n - 1, i + 1);
  const lines = linesOf(items, cols);
  const at = lines.findIndex((l) => l.includes(i));
  const to = lines[at + (key === 'up' ? -1 : 1)];
  if (!to) return i;
  return to[Math.min(lines[at]!.indexOf(i), to.length - 1)]!;
}

// ---- drawing it
type Cell = { key: string; head?: Group; i?: number };

export function Results(props: {
  items: Item[];
  hi: number;
  layout: Layout;
  groupTitle: (g: Group) => string;
  onChoose: (i: number) => void;
  /** Puts it into the message (Shift+Enter's), for what can go there. */
  onCite: (i: number) => void;
  citable: (e: Entry) => boolean;
  /** Its right-click (or held finger's) menu. */
  menu: (i: number) => MenuEntries;
  /** How many cards a line of the grid holds, as laid out now. */
  onColumns: (n: number) => void;
  refs: ViewRef[];
  empty?: string;
  /** Picking several (@ in a note): whether each is checked, drawn as a check in place of the quote button. */
  checked?: (key: string) => boolean;
  /** What a card is dragged with, when it can be dragged (an effect, onto a layer: palette-effects.ts). */
  hold?: (e: Entry) => object | undefined;
  /** The key that checks the highlighted card, drawn on it beside its check. */
  checkKey?: string;
}) {
  const width = signal(0);
  const offset = signal(0);
  const height = signal(0);
  const grid = () => props.layout === 'grid';
  const cols = () => (grid() ? Math.max(1, Math.floor((width() + GAP) / (CARD_MIN + GAP))) : 1);
  // a pixel spare, so rounding never pushes the last card of a line onto the next
  const cardWidth = () => Math.floor((width() - GAP * (cols() - 1)) / cols()) - 1;
  effect(() => props.onColumns(cols()));
  // the headers and the items, each kept by its key while the words change, so a card's picture is not made again
  // (a switch between grid and list makes them anew)
  const cells = (): Cell[] =>
    props.items.flatMap((it, i) => [
      ...(it.group !== props.items[i - 1]?.group ? [{ key: `${props.layout}|head:${it.group}:${i}`, head: it.group }] : []),
      { key: `${props.layout}|${it.group}|${it.entry.key}`, i },
    ]);
  return (
    <Scroll class="shrink" onScroll={bind((e) => offset.set(e.offset.y))} onLayout={bind((e) => height.set(e.bounds.size.height))} testID="palette-results">
      {props.empty ? (
        <Text
          class="px-(--space-4) py-(--space-6) text-center text-(length:--type-body-medium) leading-(--type-body-medium-line) text-muted-foreground"
          testID="palette-empty"
        >
          {props.empty}
        </Text>
      ) : null}
      <View
        class={grid() ? 'flex-row flex-wrap gap-(--space-3)' : 'gap-(--space-1)'}
        onLayout={bind((e) => width.set(e.bounds.size.width))}
        testID={grid() ? 'palette-grid' : 'palette-list'}
      >
        {width() ? (
          <Each of={cells()} key={(c) => c.key}>
            {(c) =>
              c().head !== undefined ? (
                <Text
                  class="w-full px-(--space-4) pb-(--space-1) pt-(--space-3) text-(length:--type-label-medium) leading-(--type-label-medium-line) font-medium text-muted-foreground"
                  testID={`palette-group-${c().head}`}
                >
                  {props.groupTitle(c().head!)}
                </Text>
              ) : (
                <Found
                  item={() => props.items[c().i!]!}
                  index={() => c().i!}
                  selected={() => c().i === props.hi}
                  grid={grid()}
                  width={cardWidth()}
                  near={(y, h) => y < offset() + height() + NEAR && y + h > offset() - NEAR}
                  onChoose={props.onChoose}
                  onCite={props.onCite}
                  citable={props.citable}
                  menu={props.menu}
                  hold={props.hold}
                  refs={props.refs}
                  checked={props.checked}
                  checkKey={props.checkKey}
                />
              )
            }
          </Each>
        ) : null}
      </View>
    </Scroll>
  );
}

/** Two entries show the same thing (an element found again by a new search is a new object with the same fields). */
const sameEntry = (a: Entry, b: Entry) =>
  a.key === b.key &&
  a.chip === b.chip &&
  a.title === b.title &&
  a.detail === b.detail &&
  a.row === b.row &&
  a.thumb === b.thumb &&
  a.preview === b.preview &&
  a.sound?.effect === b.sound?.effect &&
  a.said?.ref === b.said?.ref &&
  (a.el === b.el || (!!a.el && !!b.el && a.el.type === b.el.type && a.el.in === b.el.in && a.el.time === b.el.time && a.el.text === b.el.text));

/** One thing found: a card in the grid, a row in the list. Its picture is drawn once it has come near the screen, and
 * stays. */
function Found(props: {
  item: () => Item;
  index: () => number;
  selected: () => boolean;
  grid: boolean;
  width: number;
  near: (y: number, h: number) => boolean;
  onChoose: (i: number) => void;
  onCite: (i: number) => void;
  citable: (e: Entry) => boolean;
  menu: (i: number) => MenuEntries;
  refs: ViewRef[];
  checked?: (key: string) => boolean;
  checkKey?: string;
  hold?: (e: Entry) => object | undefined;
}) {
  const box = signal<{ y: number; h: number } | null>(null);
  const hovered = signal(false);
  // once on screen its picture is drawn, ahead of other background work while the card is there: a person waits on it.
  // A latch, not a signal an effect writes: once true it reads nothing more, and no run sets off another
  let seen = false;
  const shown = computed(() => {
    if (seen) return true;
    const b = box();
    return (seen = !!b && props.near(b.y, b.h));
  });
  let release = () => {};
  effect(() => {
    if (!shown()) return;
    const k = untracked(() => soonKeyOf(props.item().entry));
    if (k) release = wantSoon(k);
  });
  cleanup(() => release());
  // the same entry while the list is worked out again (each keystroke makes new objects): the card's parts are drawn
  // again only when what they show changed
  const e = computed(() => props.item().entry, { equals: sameEntry });
  const tone = (): Tone => (props.selected() ? 'on-secondary-container' : inkOfEntry(e()));
  const label = () => `${e().title} · ${e().detail}`;
  const place = bind((ev: { bounds: { origin: { y: number }; size: { height: number } } }) => box.set({ y: ev.bounds.origin.y, h: ev.bounds.size.height }));
  // the quote button: a finger's size and always there on a touch screen, else small and shown while hovered or
  // highlighted (it stays in its place meanwhile, so the card never changes height)
  const on = () => !!props.checked?.(e().key);
  const quote = () =>
    props.checked ? (
      <View class="flex-row items-center gap-(--space-2)">
        {props.checkKey && props.selected() ? <KeyCap k={props.checkKey} testID={`pick-check-key-${e().key}`} /> : null}
        <View class={`h-7 w-7 items-center justify-center rounded-(--radius-full) ${on() ? 'bg-primary' : ''}`} testID={`pick-check-${e().key}`}>
          <Icon name={on() ? 'check' : 'circle'} size={on() ? 16 : 20} tone={on() ? 'primary-foreground' : 'muted-foreground'} />
        </View>
      </View>
    ) : props.citable(e()) ? (
      <View class={TOUCH || hovered() || props.selected() ? '' : 'opacity-0'}>
        <IconButton
          icon="quote"
          label={tr('palette.cite')}
          size={TOUCH ? 'lg' : 'sm'}
          onPress={() => props.onCite(props.index())}
          testID={`palette-quote-${e().key}`}
        />
      </View>
    ) : null;
  // a right click on it, or a finger held on what takes its taps; inside the view measured, whose place is the list's
  const items = () => props.menu(props.index());
  const opener = menuOpener();
  const withMenu = (body: JSX.Element) => (
    <RightMenu items={items} opener={opener}>
      {body}
    </RightMenu>
  );
  const hover = {
    onMouseEnter: () => hovered.set(true),
    onMouseLeave: () => hovered.set(false),
  };
  if (props.grid)
    return (
      <View ref={(r: ViewRef) => (props.refs[props.index()] = r)} onLayout={place} {...hover} style={{ width: props.width }}>
        {withMenu(
          <TileCard
            fill={on() ? 'bg-primary-container' : props.selected() ? 'bg-secondary-container' : CARD_IDLE}
            width={props.width}
            hold={props.hold?.(e())}
            testID={`palette-row-${e().key}`}
            onPress={() => props.onChoose(props.index())}
            onLongPress={opener.hold}
            label={label()}
            cover={
              e().row ? (
                <Cover r={e().row!} shown={shown()} testID={shown() ? `palette-cover-${e().key}` : undefined} />
              ) : e().preview ? (
                <View class="overflow-hidden bg-surface-container-lowest" style={{ aspectRatio: 16 / 9, borderRadius: PICTURE_RADIUS }}>
                  <Image src={e().preview!} class="absolute inset-0 h-full w-full object-cover" testID={`palette-preview-${e().key}`} />
                </View>
              ) : e().sound ? (
                <SoundCover id={e().key} sound={e().sound!} icon={iconOfEntry(e())} tone={inkOfEntry(e())} />
              ) : e().thumb ? (
                <View class="overflow-hidden bg-surface-container-lowest" style={{ aspectRatio: 16 / 9, borderRadius: PICTURE_RADIUS }}>
                  <Picture src={e().thumb!} class="absolute inset-0 h-full w-full object-cover" />
                </View>
              ) : e().said ? (
                <SaidCover
                  moment={e().said!.moment}
                  shown={shown()}
                  fallback={<Icon name={iconOfEntry(e())} size={24} tone={inkOfEntry(e())} />}
                  testID={`palette-picture-${e().key}`}
                />
              ) : e().el ? (
                <ElementCover
                  el={e().el!}
                  shown={shown()}
                  fallback={<Icon name={iconOfEntry(e())} size={24} tone={inkOfEntry(e())} />}
                  testID={`palette-picture-${e().key}`}
                />
              ) : (
                <IconCover icon={iconOfEntry(e())} tone={inkOfEntry(e())} />
              )
            }
            icon={iconOfEntry(e())}
            tone={tone()}
            title={e().title}
            detail={e().detail}
            actions={quote()}
          />,
        )}
      </View>
    );
  return (
    <View onLayout={place} {...hover}>
      {withMenu(
        <View
          ref={(r: ViewRef) => (props.refs[props.index()] = r)}
          onPress={() => props.onChoose(props.index())}
          onLongPress={opener.hold}
          role="button"
          accessibilityState={{ selected: props.selected() }}
          class="h-14 flex-row items-center gap-(--space-3) rounded-(--radius-lg) px-(--space-4) hover:bg-accent selected:bg-secondary-container"
          accessibilityLabel={label()}
          testID={`palette-row-${e().key}`}
        >
          <View class="w-8 items-center">
            <Icon name={iconOfEntry(e())} size={20} tone={tone()} />
          </View>
          <View class="flex-1">
            <Text
              class={`truncate text-(length:--type-body-medium) leading-(--type-body-medium-line) font-medium ${props.selected() ? 'text-on-secondary-container' : 'text-foreground'}`}
            >
              {e().title}
            </Text>
            <Text class="truncate text-(length:--type-body-small) leading-(--type-body-small-line) text-muted-foreground">{e().detail}</Text>
          </View>
          {quote()}
          {e().row ? (
            <Thumb r={e().row!} shown={shown()} testID={shown() ? `palette-thumb-${e().key}` : undefined} />
          ) : e().said ? (
            <SaidThumb
              moment={e().said!.moment}
              shown={shown()}
              fallback={<Icon name={iconOfEntry(e())} size={16} tone={inkOfEntry(e())} />}
              testID={`palette-picture-${e().key}`}
            />
          ) : e().el ? (
            <ElementThumb
              el={e().el!}
              shown={shown()}
              fallback={<Icon name={iconOfEntry(e())} size={16} tone={inkOfEntry(e())} />}
              testID={`palette-picture-${e().key}`}
            />
          ) : null}
        </View>,
      )}
    </View>
  );
}
