import { pickTsx } from './tsx-picked';
// The open tabs (compositions, assets, references, compare views, media and docs), browser style, in a column down
// the preview's left or right side (tab-column.tsx, under the pinned ones).
import { batch, computed, effect, Scroll, signal, Text, untracked, View, type JSX, type ScrollRef, type ViewRef } from 'nsh';
import { Button as Press } from 'nsh/base';
import { RightMenu, type MenuEntries, type MenuEntry } from '../ui/menu';
import { copy } from './copy';
import { openExport } from './export';
import { RENAMED, renameItem } from './rename-item';
import { t as tr } from 'nsh/i18n';
import { Picker } from '../ui/select';
import { spot } from '../ui/spot';
import { IconButton } from '../ui/button';
import { Icon } from '../ui/icon';
import { iconOfComposition } from '../ui/labels';
import { KIND_NAME, tabIcon, tabTitle, tabTone } from './tab-look';
export { docTitle, isSound, KIND_NAME, tabIcon, tabTitle, tabTone } from './tab-look';
import { active, closeOtherTabs, closeTab, closeTabsRight, info, mention, openTab, references, switchTab, tabs, tell, type Tab } from '../store';
import { dragAt, draggingTab, dropAt } from '../panels';
import { clearHover } from './element-hover';
import { DragHandle, slotAmong, type DragMoves } from '../ui/panel';
import { openFormat, openNewComposition } from './format';
import { aloneId } from './alone';
import { openComposition } from './open-composition';
import { sourceComposition, sourceEntry } from './open-layer';
import { TabPeek } from './tab-card';
import { startPublishItems } from './publish';
import { tabItem } from './publish-pick';
import { flipTabs, iconsOnly, otherSide, tabsPlace } from './tab-layout';
import { tabShows } from './tab-views';
import { boxOf, columnArea, columnRef, columnRefs, gridSlot, inside, pin, pinKey, pinnable, pinned, pins, unpin, type Box } from './pins';
import { bind, here, scoped } from '../scope';
import { othersOn, RowFaces } from './presence-rows';
import { tabComposition } from './history-list';

/** Moving the column to the other side, in words and as an icon: the side button and a tab's right-click menu. */
const SIDE_LABEL = { left: 'preview.tabs_left', right: 'preview.tabs_right' } as const;
const SIDE_ICON = { left: 'panel-left', right: 'panel-right' } as const;
const toOtherSide = (): MenuEntry => ({ label: tr(SIDE_LABEL[otherSide()]), icon: SIDE_ICON[otherSide()], onSelect: flipTabs, testID: 'tab-menu-side' });
/** Pinning and the other side, for a tab's (or a pin's) right-click menu. */
export const pinAndPlaces = (t: Tab | undefined): MenuEntries => [
  t && pinnable(t)
    ? pinned(t)
      ? { label: tr('preview.tab_unpin'), icon: 'pin-off', onSelect: () => unpin(t), testID: 'tab-menu-unpin' }
      : { label: tr('preview.tab_pin'), icon: 'pin', onSelect: () => pin(t), testID: 'tab-menu-pin' }
    : false,
  toOtherSide(),
];

/** A tab showing what a bundle can carry offers to publish it, as its row in the library does. */
function publishTab(t: Tab | undefined): MenuEntries {
  const it = t && tabItem(t);
  return t && it
    ? [{ label: tr('publish.item_menu'), icon: 'cloud-upload', onSelect: () => startPublishItems([{ ...it, title: tabTitle(t), detail: '', tags: [] }]) }]
    : [];
}

/** What a tab of a composition, an asset or a reference can do as the library's row does: go into the message, have its
 * name copied, become a video, take another name. */
export const tabItems = (t: Tab | undefined): MenuEntries => {
  if (!t || !(t.kind === 'composition' || t.kind === 'asset' || t.kind === 'reference')) return [];
  const kind = t.kind;
  const title = tabTitle(t);
  return [
    {
      label: tr('menu.preview.quote'),
      icon: 'quote',
      onSelect: () => {
        mention({ kind, id: t.name, label: title });
        tell(tr('library.quoted', { title }));
      },
      testID: 'tab-menu-quote',
    },
    { label: tr('menu.copy_name'), icon: 'copy', onSelect: () => void copy(t.name, title), testID: 'tab-menu-copy' },
    kind === 'composition' && { label: tr('library.export_as_video_one'), icon: 'film', onSelect: () => openExport([t.name]), testID: 'tab-menu-export' },
    RENAMED.has(kind) && {
      label: tr('menu.library.rename'),
      icon: 'pencil-line',
      onSelect: () => void renameItem(kind, t.name, title),
      testID: 'tab-menu-rename',
    },
  ];
};

// a tab's right-click menu, as in a browser: what it is (its format, the message, its name, a video), where tabs go,
// then closing it, the others, or the ones to its right
const tabMenu = (i: number): MenuEntries => [
  // a composition's size and frame rate are changed from its tab (the preview's header keeps its room for the tabs), in
  // JSON or in TSX; a tab showing one element alone shows no composition's format
  !!tabComposition(tabs()[i] ?? null) &&
    !tabs()[i]?.only && {
      label: tr('format.title'),
      icon: 'ruler',
      onSelect: () => {
        switchTab(i);
        openFormat('edit');
      },
      testID: 'tab-menu-format',
    },
  // the composition a placed one places, as the button on the row of the tab in front (which a narrow column has no room for)
  i === active() && sourceEntry(aloneId()),
  ...tabItems(tabs()[i]),
  // what it shows, to the Marketplace (a media file, a skill or a rule; signed out, it asks to sign in first)
  ...publishTab(tabs()[i]),
  { type: 'separator' },
  // pinned, it stays at the top of the column; and the column moves to the preview's other side
  ...pinAndPlaces(tabs()[i]),
  { type: 'separator' },
  { label: tr('preview.tab_close'), icon: 'x', onSelect: () => closeTab(i), testID: 'tab-menu-close' },
  { label: tr('preview.tab_close_others'), icon: 'x', disabled: tabs().length < 2, onSelect: () => closeOtherTabs(i) },
  { label: tr('preview.tab_close_right'), icon: 'arrow-right-to-line', disabled: i >= tabs().length - 1, onSelect: () => closeTabsRight(i) },
];

// a tab's menu is open: its hint stays away, or it covers the menu and takes the first Escape
export const tabMenuOpen = scoped(false);
/** Wraps a tab (or a pin) in its right-click menu, the system's on the desktop and drawn on the web. */
export function TabMenu(props: { items: () => MenuEntries; grow?: boolean; children: JSX.Element }) {
  return (
    <RightMenu items={props.items} class={props.grow ? 'min-w-0 flex-1' : 'min-w-0 shrink'} onOpenChange={(open) => tabMenuOpen.set(open)}>
      {props.children}
    </RightMenu>
  );
}

/** Moves tab `from` to spot `to` (counted without it); the tab in front stays in front. Both headers show this one order. */
export function moveTab(from: number, to: number) {
  const list = [...tabs()];
  const [t] = list.splice(from, 1);
  if (!t || to === from) return;
  list.splice(to, 0, t);
  const front = tabs()[active()];
  batch(() => {
    tabs.set(list);
    active.set(front ? list.indexOf(front) : 0);
  });
}

/** Near either end of the column while a tab is dragged, it scrolls this far each move, to reach the tabs out of view. */
const DRAG_EDGE = 32;
const DRAG_STEP = 16;

/** The column's side button: a press moves it to the preview's other side (its icon shows that side). */
export function SideButton() {
  return <IconButton icon={SIDE_ICON[otherSide()]} label={tr(SIDE_LABEL[otherSide()])} size="sm" onPress={flipTabs} testID="tabs-side" />;
}

// Browser-style tabs: compositions and assets open one over another; each keeps its own playhead and selection.
/** What a tab's press does besides switching to it, as tab-column.tsx's peek gives it: while the mouse rests on it or a
 * finger holds it, a composition nested in the one in front is outlined on the preview. */
export type Peeking = { hover: { onMouseEnter: () => void; onMouseLeave: () => void }; press: { onPressDown: () => void; onPressUp: () => void } };

/** Down the column at the preview's side, every tab with its name cut short with … (only its icon while the column is
 * narrow). `add: false` leaves out the + that opens another tab. */
/** How tall the list of open tabs is with nothing cut: its tabs, the gap, and the row with + and the side button. The
 * column gives its top part no more than this (tab-column.tsx). */
const listContent = scoped(0);
const listFoot = scoped(0);
export const listNeeds = (limit = Infinity) => Math.min(limit, listContent()) + listFoot() + 2;

export function OpenTabs(props: { add?: boolean; peek?: (t: Tab) => Peeking } = {}) {
  const items = computed(() => [
    { value: 'new:composition', title: tr('preview.new_composition'), icon: 'layers-plus' as const },
    ...(info()?.compositions ?? []).map((c) => ({
      value: 'format' in c && c.format === 'tsx' ? `tsx:compositions/${c.name}.tsx` : `composition:${c.name}`,
      title: `${tr('preview.kind.composition')} · ${c.title}`,
      icon: iconOfComposition(c.icon),
    })),
    ...(info()?.assets ?? []).map((a) => ({ value: `asset:${a}`, title: `${tr('preview.kind.asset')} · ${a}` })),
    ...references().map((r) => ({ value: `reference:${r.path}`, title: `${tr('preview.reference')} · ${r.name}` })),
  ]);
  const title = tabTitle;
  /** Whether a tab shows its name: unless the column is too narrow. */
  const named = () => !iconsOnly();
  /** A pinned tab stands in the column's pinned grid, not in its list. */
  const hidden = (t: Tab) => pinned(t);
  // the open tabs scroll down the column: the active one is scrolled into view, and + stays outside, always in reach
  let strip: ScrollRef | undefined;
  const edges: { at: number; size: number }[] = [];
  const x = signal(0);
  const view = signal(0);
  const content = signal(0);
  const max = computed(() => Math.max(0, content() - view()));
  const to = (nx: number) => {
    const n = Math.max(0, Math.min(max(), nx));
    strip?.scrollTo({ y: n, animated: false });
    x.set(n);
  };
  // The tab in front is kept in view while the strip is laid out again (an arrow or the format chip showing or hiding
  // changes its width), until the person scrolls it with the wheel, a swipe or an arrow; then it stays where they put
  // it until another tab comes to the front. Re-aligning after a hand scroll pulled it back to the active tab.
  let front = '';
  let follow = true;
  const byHand = (nx?: number) => {
    follow = false;
    if (nx !== undefined) to(nx);
  };
  effect(() => {
    const i = active();
    const t = tabs()[i];
    edges.length = tabs().length;
    const box = edges[i];
    const w = view();
    content();
    if (!t) return;
    const key = pinKey(t);
    if (key !== front) {
      front = key;
      follow = true;
    }
    if (!follow || !box || !w) return;
    const now = untracked(x);
    if (box.at < now) to(box.at);
    else if (box.at + box.size > now + w) to(box.at + box.size - w + 16);
  });
  // A tab dragged down the column goes to where it is let go, the way a panel's tab moves in its header: the same
  // handle, the same bar between the tabs where it goes in, the same chip under the pointer, counted top to bottom.
  const dragged = signal<number | null>(null);
  let row: ViewRef | undefined;
  const rememberList = columnArea('list');
  const along = (p: { x: number; y: number }) => p.y;
  const tabDrag = (i: number): DragMoves => {
    let boxes: Box[] = [];
    let area: Box | null = null;
    // down the column, the pinned grid takes a tab let go over it (pinned at the spot it is let go)
    let grid: Box | null = null;
    let cells: Box[] = [];
    let x0 = 0;
    // the others shown (not the pinned ones down the column), by their place in the whole list
    let shown: number[] = [];
    // the others' spans along the strip as they are now: measured when the drag starts, moved by however far it scrolled since
    const others = () => shown.map((j) => ({ x: boxes[j]!.y - (x() - x0), w: boxes[j]!.h }));
    const slot = (p: { x: number; y: number }) => slotAmong(others(), along(p));
    /** Slot `k` among the others shown, as a spot in the whole list counted without the tab dragged. */
    const inList = (k: number) => {
      const j = shown[k] ?? (shown.length ? shown[shown.length - 1]! + 1 : i);
      return j > i ? j - 1 : j;
    };
    const follow = (p: { x: number; y: number }) => {
      dragAt.set(p);
      if (inside(grid, p)) {
        const { bar } = gridSlot(cells, p);
        return dropAt.set({ ...grid!, label: tr('preview.tab_pin'), bar: bar ?? { x: grid!.x + 4, y: grid!.y + 4, w: 4, h: grid!.h - 8 } });
      }
      if (!area) return;
      const start = area.y;
      const size = area.h;
      if (along(p) < start + DRAG_EDGE) byHand(x() - DRAG_STEP);
      else if (along(p) > start + size - DRAG_EDGE) byHand(x() + DRAG_STEP);
      const { bar } = slot(p);
      const at = Math.max(start, Math.min(start + size - 4, bar));
      dropAt.set({
        ...area,
        label: tr('layout.drop_move', { me: title(tabs()[i]!) }),
        bar: { x: area.x + 8, y: at - 2, w: area.w - 16, h: 4 },
      });
    };
    const end = (p: { x: number; y: number }, cancelled: boolean) => {
      const toPins = !cancelled && inside(grid, p) ? gridSlot(cells, p).index : null;
      const to = cancelled || !area || toPins !== null ? null : inList(slot(p).index);
      batch(() => {
        draggingTab.set(null);
        dragged.set(null);
        dropAt.set(null);
        dragAt.set(null);
      });
      if (toPins !== null) pin(tabs()[i]!, toPins);
      if (to !== null) moveTab(i, to);
    };
    return {
      grant: (e) => {
        const t = tabs()[i];
        if (!t) return;
        clearHover();
        draggingTab.set({ icon: tabIcon(t), title: title(t) });
        dragged.set(i);
        dragAt.set({ x: e.pageX, y: e.pageY });
        x0 = x();
        const w = here();
        shown = tabs().flatMap((t, j) => (j === i || hidden(t) ? [] : [j]));
        const refs = columnRefs();
        const cellRefs = pins().map((q) => refs.cells.get(pinKey(q)));
        void Promise.all([boxOf(row), boxOf(refs.grid), ...tabs().map((tab) => boxOf(refs.tabs.get(pinKey(tab)))), ...cellRefs.map(boxOf)]).then(
          ([r, g, ...b]) =>
            w.run(() => {
              if (!draggingTab()) return;
              area = r;
              grid = g;
              boxes = b.slice(0, tabs().length).map((v) => v ?? { x: 0, y: 0, w: 0, h: 0 });
              cells = b.slice(tabs().length).flatMap((c) => (c ? [c] : []));
              follow(untracked(dragAt) ?? { x: e.pageX, y: e.pageY });
            }),
        );
      },
      move: (e) => follow({ x: e.pageX, y: e.pageY }),
      release: (e) => end({ x: e.pageX, y: e.pageY }, false),
      cancel: (e) => end({ x: e.pageX, y: e.pageY }, true),
    };
  };
  const add = () => (
    <If when={props.add !== false}>
      <Picker
        items={items()}
        value={null}
        icon="plus"
        onChange={(v) => {
          if (v === 'new:composition') return openNewComposition();
          const [kind, ...rest] = v.split(':');
          openTab({ kind: kind as Tab['kind'], name: rest.join(':') });
        }}
        label={tr('preview.open_tab')}
        testID="open-tab"
      />
    </If>
  );
  return (
    <View
      // down the column the list is as tall as its tabs, up to the room there is: the element list under it takes the rest
      class="min-h-0 shrink gap-(--space-1)"
      ref={(r: ViewRef) => {
        row = r;
        rememberList(r);
      }}
      testID="tabs-vertical"
    >
      <Scroll
        class="min-h-0 shrink grow-0"
        testID="tab-strip"
        ref={(r) => (strip = r)}
        scrollEventThrottle={50}
        onScroll={bind((e) => x.set(e.offset.y))}
        onWheel={bind(() => byHand())}
        onLayout={bind((e) => view.set(e.bounds.size.height))}
      >
        <View
          class="gap-(--space-1) pb-(--space-2)"
          onLayout={bind((e) => {
            content.set(e.bounds.size.height);
            listContent.set(e.bounds.size.height);
          })}
        >
          {tabs().map((t, i) => {
            if (hidden(t)) return null;
            const drag = tabDrag(i);
            // the guide (and a test's picture of a held drag) drags a tab by the same handlers as a hand
            const mine = spot(`tab-${t.kind}-${tabShows(t)}`, undefined, { drag });
            const p = props.peek?.(t);
            const remember = columnRef(columnRefs().tabs, pinKey(t));
            return (
              <View
                // a tab takes the column's width: a long name ends in … and
                // shows whole on hover
                class={`h-9 w-full flex-row items-center rounded-(--radius-full) ${named() ? 'pr-(--space-2)' : 'justify-center'} ${dragged() === i ? 'bg-secondary-container' : i === active() ? 'bg-surface-container-lowest' : 'hover:bg-accent'}`}
                testID={`tab-${t.kind}-${tabShows(t)}`}
                ref={(r: ViewRef) => {
                  remember(r);
                  mine?.(r);
                }}
                onLayout={bind((e) => (edges[i] = { at: e.bounds.origin.y, size: e.bounds.size.height }))}
              >
                {/* pressed and moved a little, a tab is dragged, as a rail switch is: with a mouse any way; on a touch
                    screen up or down (a sideways swipe is left to the rest of the window) */}
                <DragHandle drag={drag} axis="y" class={named() ? 'min-w-0 flex-1' : 'min-w-0 shrink'}>
                  <TabMenu items={() => tabMenu(i)} grow={named()}>
                    <TabPeek t={t} placement={tabsPlace() === 'right' ? 'left' : 'right'} off={tabMenuOpen()} grow={named()}>
                      <Press
                        {...p?.hover}
                        {...p?.press}
                        onPress={() => {
                          switchTab(i);
                          if (t.kind === 'tsx') pickTsx({ kind: 'none' });
                        }}
                        selected={i === active()}
                        class={`h-9 min-w-0 flex-row items-center gap-(--space-2) ${named() ? 'flex-1 pl-(--space-4) pr-(--space-2)' : 'shrink px-(--space-3)'}`}
                        accessibilityLabel={`${KIND_NAME(t.kind)} ${title(t)}`}
                        testID={`tab-handle-${t.kind}-${tabShows(t)}`}
                      >
                        <Icon name={tabIcon(t)} size={16} tone={tabTone(t, i === active())} />
                        <If when={named()}>
                          <Text
                            class={`min-w-0 shrink truncate text-(length:--type-body-medium) leading-(--type-body-medium-line) ${i === active() ? 'font-medium text-foreground' : 'text-muted-foreground'}`}
                            testID={`tab-name-${t.kind}-${tabShows(t)}`}
                          >
                            {title(t)}
                          </Text>
                        </If>
                      </Press>
                    </TabPeek>
                  </TabMenu>
                </DragHandle>
                {/* the others with this composition in front (presence-rows.tsx) */}
                <If when={named() ? tabComposition(t) : undefined}>{(c) => <RowFaces who={othersOn(c())} bare testID={`tab-presence-${c()}`} />}</If>
                {/* the tab in front shows a composition as it is placed: the one it places, edited for every use */}
                <If when={named() && i === active() ? sourceComposition(aloneId()) : undefined}>
                  {(name) => (
                    <IconButton
                      icon="external-link"
                      label={tr('preview.open_source')}
                      hint={`${tr('preview.open_source')}\n${tr('preview.open_source_hint')}`}
                      size="sm"
                      onPress={() => openComposition(name())}
                      testID="alone-source"
                    />
                  )}
                </If>
                {/* an icon-only tab has no ×, as a browser's narrow tabs: its right-click menu closes it */}
                <If when={named()}>
                  <IconButton
                    icon="x"
                    label={tr('layout.close_panel', { name: title(t) })}
                    size="sm"
                    onPress={() => closeTab(i)}
                    testID={`close-${t.kind}-${tabShows(t)}`}
                  />
                </If>
              </View>
            );
          })}
        </View>
      </Scroll>
      {/* down a narrow column the + and the side button stand one over the other */}
      <View
        class={iconsOnly() ? 'items-center gap-(--space-1)' : 'flex-row items-center justify-between'}
        onLayout={bind((e) => listFoot.set(e.bounds.size.height))}
      >
        {add()}
        <SideButton />
      </View>
    </View>
  );
}
