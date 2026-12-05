// The open tabs (compositions, assets, references, compare views, media and docs), browser style. They sit in a column
// down the preview's left or right side (tab-column.tsx, under the pinned ones), or (a setting kept on this device)
// along the preview's header.
import { batch, computed, effect, platform, Scroll, signal, Text, untracked, View, type JSX, type ScrollRef, type ViewRef } from 'nsh';
import { Button as Press, ContextMenu, MenuItem as MenuRow } from 'nsh/base';
import { Menu } from 'nsh/desktop';
import { t as tr } from 'nsh/i18n';
import { Picker } from '../ui/select';
import { spot } from '../ui/spot';
import { IconButton } from '../ui/button';
import { Icon, type IconName } from '../ui/icon';
import { KIND_NAME, tabIcon, tabTitle, tabTone } from './tab-look';
export { docTitle, isSound, KIND_NAME, tabIcon, tabTitle, tabTone } from './tab-look';
import { active, closeOtherTabs, closeTab, closeTabsRight, info, openTab, references, switchTab, tabs, type Tab } from '../store';
import { dragAt, draggingTab, dropAt } from '../panels';
import { DragHandle, slotAmong, type DragMoves } from '../ui/panel';
import { openFormat } from './format';
import { TabPeek } from './tab-card';
import { startPublishItems } from './publish';
import { tabItem } from './publish-pick';
import { iconsOnly, setTabs, tabNames, tabsLayout, tabsPlace, type TabsPlace } from './tab-layout';
import { boxOf, columnRefs, gridSlot, inside, pin, pinKey, pinnable, pinned, pins, unpin, type Box } from './pins';
import { bind, here, scoped } from '../scope';

/** The places the tabs can go, each a menu item: the tab bar's menu and a tab's right-click menu offer the same. */
const PLACE_LABEL = { left: 'preview.tabs_left', right: 'preview.tabs_right', top: 'preview.tabs_horizontal' } as const;
export const placeTitle = (p: TabsPlace) => tr(PLACE_LABEL[p]);
export const PLACES: TabsPlace[] = ['left', 'right', 'top'];
/** Pinning and the places, for a tab's (or a pin's) right-click menu. */
export const pinAndPlaces = (t: Tab | undefined): TabMenuItem[] => [
  ...(t && tabsLayout() === 'vertical' && pinnable(t)
    ? [pinned(t) ? { label: tr('preview.tab_unpin'), onSelect: () => unpin(t) } : { label: tr('preview.tab_pin'), onSelect: () => pin(t) }]
    : []),
  ...PLACES.filter((p) => p !== tabsPlace()).map((p) => ({ label: placeTitle(p), onSelect: () => setTabs({ place: p }) })),
];

/** A tab showing what a bundle can carry offers to publish it, as its row in the library does. */
function publishTab(t: Tab | undefined): TabMenuItem[] {
  const it = t && tabItem(t);
  return t && it ? [{ label: tr('publish.item_menu'), onSelect: () => startPublishItems([{ ...it, title: tabTitle(t), detail: '', tags: [] }]) }] : [];
}

// a tab's right-click menu, as in a browser: close it, the others, or the ones to its right
export type TabMenuItem = { label: string; disabled?: boolean; onSelect: () => void };
const tabMenu = (i: number): TabMenuItem[] => [
  // a composition's size and frame rate are changed from its tab (the preview's header keeps its room for the tabs)
  ...(tabs()[i]?.kind === 'composition'
    ? [
        {
          label: tr('format.title'),
          onSelect: () => {
            switchTab(i);
            openFormat('edit');
          },
        },
      ]
    : []),
  // what it shows, to the Marketplace (a media file, a skill or a rule; signed out, it asks to sign in first)
  ...publishTab(tabs()[i]),
  { label: tr('preview.tab_close'), onSelect: () => closeTab(i) },
  { label: tr('preview.tab_close_others'), disabled: tabs().length < 2, onSelect: () => closeOtherTabs(i) },
  { label: tr('preview.tab_close_right'), disabled: i >= tabs().length - 1, onSelect: () => closeTabsRight(i) },
  // pinned, it stays at the top of the column; and the tabs move between the preview's sides and its header
  ...pinAndPlaces(tabs()[i]),
];

// a tab's drawn menu is open: its hint stays away, or it covers the menu and takes the first Escape
export const tabMenuOpen = scoped(false);
// the desktop's own menu: the hint stays away while it is open too, or it shows beside the menu
export const popTabMenu = (items: TabMenuItem[], at: { x: number; y: number }) => {
  tabMenuOpen.set(true);
  void Promise.resolve(Menu.popup(items, at)).finally(() => tabMenuOpen.set(false));
};
/** Wraps a tab: on the web, where `Menu.popup` does nothing, its right click opens the same items drawn by the app. */
export function TabMenu(props: { items: () => TabMenuItem[]; grow?: boolean; children: JSX.Element }) {
  if (platform.os !== 'web') return props.children;
  return (
    <ContextMenu
      class={props.grow ? 'min-w-0 flex-1' : 'min-w-0 shrink'}
      popupClass="min-w-48 rounded-(--radius) bg-surface-container-highest p-(--space-2) shadow-lg"
      trigger={props.children}
      onOpenChange={(e) => tabMenuOpen.set(e.open)}
    >
      {props.items().map((m) => (
        <MenuRow
          disabled={m.disabled}
          onSelect={m.onSelect}
          class="rounded-(--radius-sm) px-(--space-4) py-(--space-3) hover:bg-accent focus:bg-accent disabled:opacity-40"
        >
          <Text class="text-(length:--type-body-medium) leading-(--type-body-medium-line) text-foreground">{m.label}</Text>
        </MenuRow>
      ))}
    </ContextMenu>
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

/** Near either end of the strip while a tab is dragged, it scrolls this far each move, to reach the tabs out of view. */
const DRAG_EDGE = 32;
const DRAG_STEP = 16;

const PLACE_ICON: Record<TabsPlace, IconName> = { left: 'panel-left', right: 'panel-right', top: 'panel-top' };
/** The tab bar's own menu: the column at the preview's left or right, or the strip along its header. */
export function PlaceMenu() {
  return (
    <Picker
      items={PLACES.map((p) => ({ value: p, title: placeTitle(p), icon: PLACE_ICON[p] }))}
      value={tabsPlace()}
      icon={PLACE_ICON[tabsPlace()]}
      onChange={(v) => setTabs({ place: v as TabsPlace })}
      label={tr('preview.tabs_place')}
      testID="tabs-layout"
    />
  );
}

// Browser-style tabs: compositions and assets open side by side; each keeps its own playhead and selection.
/** `add: false` leaves out the + that opens another tab. `vertical` lays them down a column at the preview's side
 * (every tab with its name, cut short with …); along the header a tab not in front shows only its icon, its name on
 * hover, unless Settings shows every name. */
export function OpenTabs(props: { add?: boolean; vertical?: boolean } = {}) {
  const v = props.vertical === true;
  const items = computed(() => [
    { value: 'new:composition', title: tr('preview.new_composition') },
    ...(info()?.compositions ?? []).map((c) => ({ value: `composition:${c.name}`, title: `${tr('preview.kind.composition')} · ${c.title}` })),
    ...(info()?.assets ?? []).map((a) => ({ value: `asset:${a}`, title: `${tr('preview.kind.asset')} · ${a}` })),
    ...references().map((r) => ({ value: `reference:${r.path}`, title: `${tr('preview.reference')} · ${r.name}` })),
  ]);
  const title = tabTitle;
  /** Whether tab `i` shows its name: down the column unless it is too narrow; along the header the one in front, or
   * all when asked. */
  const named = (i: number) => (v ? !iconsOnly() : i === active() || tabNames());
  /** A pinned tab stands in the column's pinned grid, not in its list. */
  const hidden = (t: Tab) => v && pinned(t);
  // the open tabs scroll along the strip (sideways in the header, down the column). Along the header arrows show when
  // some are out of view (a mouse wheel does not scroll sideways), the active one is scrolled into view, and + stays
  // outside, always in reach.
  let strip: ScrollRef | undefined;
  const edges: { at: number; size: number }[] = [];
  const x = signal(0);
  const view = signal(0);
  const content = signal(0);
  const max = computed(() => Math.max(0, content() - view()));
  const to = (nx: number) => {
    const n = Math.max(0, Math.min(max(), nx));
    strip?.scrollTo(v ? { y: n, animated: false } : { x: n, animated: false });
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
    const key = `${t.kind}:${t.name}`;
    if (key !== front) {
      front = key;
      follow = true;
    }
    if (!follow || !box || !w) return;
    const now = untracked(x);
    if (box.at < now) to(box.at);
    else if (box.at + box.size > now + w) to(box.at + box.size - w + 16);
  });
  // A tab dragged along the strip goes to where it is let go, the way a panel's tab moves in its header: the same
  // handle, the same bar between the tabs where it goes in, the same chip under the pointer. Down the column the
  // same, counted top to bottom.
  const tabRefs: (ViewRef | undefined)[] = [];
  const dragged = signal<number | null>(null);
  let row: ViewRef | undefined;
  const along = (p: { x: number; y: number }) => (v ? p.y : p.x);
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
    const others = () => shown.map((j) => ({ x: (v ? boxes[j]!.y : boxes[j]!.x) - (x() - x0), w: v ? boxes[j]!.h : boxes[j]!.w }));
    const slot = (p: { x: number; y: number }) => slotAmong(others(), along(p));
    /** Slot `k` among the others shown, as a spot in the whole list counted without the tab dragged. */
    const inList = (k: number) => {
      const j = shown[k] ?? (shown.length ? shown[shown.length - 1]! + 1 : i);
      return j > i ? j - 1 : j;
    };
    const follow = (p: { x: number; y: number }) => {
      dragAt.set(p);
      if (v && inside(grid, p)) {
        const { bar } = gridSlot(cells, p);
        return dropAt.set({ ...grid!, label: tr('preview.tab_pin'), bar: bar ?? { x: grid!.x + 4, y: grid!.y + 4, w: 4, h: grid!.h - 8 } });
      }
      if (!area) return;
      const start = v ? area.y : area.x;
      const size = v ? area.h : area.w;
      if (along(p) < start + DRAG_EDGE) byHand(x() - DRAG_STEP);
      else if (along(p) > start + size - DRAG_EDGE) byHand(x() + DRAG_STEP);
      const { bar } = slot(p);
      const at = Math.max(start, Math.min(start + size - 4, bar));
      dropAt.set({
        ...area,
        label: tr('layout.drop_move', { me: title(tabs()[i]!) }),
        bar: v ? { x: area.x + 8, y: at - 2, w: area.w - 16, h: 4 } : { x: at - 2, y: area.y + 8, w: 4, h: area.h - 16 },
      });
    };
    const end = (p: { x: number; y: number }, cancelled: boolean) => {
      const toPins = !cancelled && v && inside(grid, p) ? gridSlot(cells, p).index : null;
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
        draggingTab.set({ icon: tabIcon(t), title: title(t) });
        dragged.set(i);
        dragAt.set({ x: e.pageX, y: e.pageY });
        x0 = x();
        const w = here();
        shown = tabs().flatMap((t, j) => (j === i || hidden(t) ? [] : [j]));
        const refs = columnRefs();
        const cellRefs = pins().map((q) => refs.cells.get(pinKey(q)));
        void Promise.all([boxOf(row), boxOf(v ? refs.grid : undefined), ...tabs().map((_, j) => boxOf(tabRefs[j])), ...cellRefs.map(boxOf)]).then(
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
          if (v === 'new:composition') return openFormat('new');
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
      class={v ? 'min-h-0 shrink gap-(--space-1)' : 'flex-1 flex-row items-center gap-(--space-1)'}
      ref={(r: ViewRef) => {
        row = r;
        if (v) columnRefs().list = r;
      }}
      testID={`tabs-${v ? 'vertical' : 'horizontal'}`}
    >
      <If when={!v && x() > 1}>
        <IconButton icon="chevron-left" label={tr('preview.tabs_back')} size="sm" onPress={() => byHand(x() - view() * 0.8)} testID="tabs-back" />
      </If>
      <Scroll
        horizontal={!v}
        class={v ? 'min-h-0 shrink grow-0' : 'flex-1'}
        testID="tab-strip"
        ref={(r) => (strip = r)}
        scrollEventThrottle={50}
        onScroll={bind((e) => x.set(v ? e.offset.y : e.offset.x))}
        onWheel={bind(() => byHand())}
        onLayout={bind((e) => view.set(v ? e.bounds.size.height : e.bounds.size.width))}
      >
        <View
          class={v ? 'gap-(--space-1) pb-(--space-2)' : 'flex-row items-center gap-(--space-2) pr-(--space-2)'}
          onLayout={bind((e) => content.set(v ? e.bounds.size.height : e.bounds.size.width))}
        >
          {tabs().map((t, i) => {
            if (hidden(t)) return null;
            const drag = tabDrag(i);
            // the guide (and a test's picture of a held drag) drags a tab by the same handlers as a hand
            const mine = spot(`tab-${t.kind}-${t.name}`, undefined, { drag });
            return (
              <View
                // along the header a tab is at most 15rem wide: a long name (a compare tab's title is a whole sentence)
                // ends in … and shows whole on hover; down the column it takes the column's width
                class={`h-9 flex-row items-center rounded-(--radius-full) ${v ? 'w-full' : 'max-w-60'} ${v && !named(i) ? 'justify-center' : ''} ${named(i) ? 'pr-(--space-2)' : ''} ${dragged() === i ? 'bg-secondary-container' : i === active() ? 'bg-surface-container-lowest' : 'hover:bg-accent'}`}
                testID={`tab-${t.kind}-${t.name}`}
                ref={(r: ViewRef) => {
                  tabRefs[i] = r;
                  if (v) columnRefs().tabs.set(pinKey(t), r);
                  mine?.(r);
                }}
                onLayout={bind(
                  (e) => (edges[i] = v ? { at: e.bounds.origin.y, size: e.bounds.size.height } : { at: e.bounds.origin.x, size: e.bounds.size.width }),
                )}
              >
                {/* a finger swipes the strip to scroll it, so only a mouse drags a tab */}
                <DragHandle drag={drag} movable={() => platform.desktop} class={v && named(i) ? 'min-w-0 flex-1' : 'min-w-0 shrink'}>
                  <TabMenu items={() => tabMenu(i)} grow={v && named(i)}>
                    <TabPeek t={t} placement={!v ? 'bottom' : tabsPlace() === 'right' ? 'left' : 'right'} off={tabMenuOpen()} grow={v && named(i)}>
                      <Press
                        onPress={() => switchTab(i)}
                        onContextMenu={platform.os === 'web' ? undefined : (e) => popTabMenu(tabMenu(i), e.pagePosition)}
                        selected={i === active()}
                        class={`h-9 min-w-0 flex-row items-center gap-(--space-2) ${v && named(i) ? 'flex-1' : 'shrink'} ${named(i) ? 'pl-(--space-4) pr-(--space-2)' : 'px-(--space-3)'}`}
                        accessibilityLabel={`${KIND_NAME(t.kind)} ${title(t)}`}
                        testID={`tab-handle-${t.kind}-${t.name}`}
                      >
                        <Icon name={tabIcon(t)} size={16} tone={tabTone(t, i === active())} />
                        <If when={named(i)}>
                          <Text
                            class={`min-w-0 shrink truncate text-(length:--type-body-medium) leading-(--type-body-medium-line) ${i === active() ? 'font-medium text-foreground' : 'text-muted-foreground'}`}
                            testID={`tab-name-${t.kind}-${t.name}`}
                          >
                            {title(t)}
                          </Text>
                        </If>
                      </Press>
                    </TabPeek>
                  </TabMenu>
                </DragHandle>
                {/* an icon-only tab has no ×, as a browser's narrow tabs: its right-click menu closes it */}
                <If when={named(i)}>
                  <IconButton
                    icon="x"
                    label={tr('layout.close_panel', { name: title(t) })}
                    size="sm"
                    onPress={() => closeTab(i)}
                    testID={`close-${t.kind}-${t.name}`}
                  />
                </If>
              </View>
            );
          })}
        </View>
      </Scroll>
      <If when={!v && max() - x() > 1}>
        <IconButton icon="chevron-right" label={tr('preview.tabs_more')} size="sm" onPress={() => byHand(x() + view() * 0.8)} testID="tabs-more" />
      </If>
      {/* down a narrow column the + and the place menu stand one over the other */}
      <If
        when={v}
        else={
          <>
            {add()}
            <PlaceMenu />
          </>
        }
      >
        <View class={iconsOnly() ? 'items-center gap-(--space-1)' : 'flex-row items-center justify-between'}>
          {add()}
          <PlaceMenu />
        </View>
      </If>
    </View>
  );
}
