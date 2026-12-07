// The tab column at the preview's left or right side, as a browser's vertical tabs: the pinned tabs in a grid at the
// top, then the open tabs (tabs.tsx), then the elements of the composition in front (tab-elements.tsx), or in an element's own tab the values it tunes (params.tsx). It is a part of the preview's own: a handle beside it (the layout's handle) makes
// it wider or narrower within TAB_MIN..TAB_MAX, narrow it folds its tabs to their icons; resting on the handle says so,
// and a click on it folds the column to its narrowest, the next opens it back to the width it had. The side button under its tabs moves it to the preview's other side.
import { batch, signal, Text, untracked, View, type JSX, type ViewRef } from 'nsh';
import { Button as Press, ResizablePanel, ResizablePanelGroup, Tooltip, type ResizeHandleContext } from 'nsh/base';
import { t as tr } from 'nsh/i18n';
import { Icon } from '../ui/icon';
import { DragHandle, H_HANDLE, slotAmong, type DragMoves } from '../ui/panel';
import { spot } from '../ui/spot';
import { dragAt, draggingTab, dropAt } from '../panels';
import { bind, here } from '../scope';
import { noteHandle } from '../ui/collapse';
import { active, openTab, tabs } from '../store';
import { boxOf, columnRefs, gridSlot, inside, openIndex, pin, pinKey, pins, unpin, type Box, type Pin } from './pins';
import { TabPeek } from './tab-card';
import { ElementList } from './tab-elements';
import { ParamList } from './param-rows';
import { WithEdits } from './compare-edits';
import { drawnOf, peek, tabElements } from './peek';
import { folded, iconsOnly, liveWidth, setTabs, TAB_MAX, TAB_MIN, tabsPlace, tabWidth, toggleFold } from './tab-layout';
import { moveTab, OpenTabs, pinAndPlaces, TabMenu, tabItems, tabMenuOpen, tabIcon, tabTitle, tabTone } from './tabs';
import type { MenuEntries } from '../ui/menu';

/** A pinned tab's cell, icon over its name (two lines at most): at least this wide, and this tall; the grid fits as
 * as many to a row as the column's width takes. Narrow (icons only), a cell is the icon alone in a CELL square. */
const LABELLED_W = 64;
const LABELLED_H = 68;
const CELL = 44;
/** The grid's gap and its padding inside its block (--space-2). */
const GAP = 4;
/** The pointer rests on the handle this long before its tooltip says what it does. */
const TIP_MS = 500;
/** The stage keeps at least this much beside the column. */
const STAGE_MIN = 240;

/** Reads a handle's states: a press let go without dragging is a click. */
function clicks(onClick: () => void) {
  let pressed = false;
  let dragged = false;
  return (state: ResizeHandleContext['state']) => {
    if (state === 'pressed') {
      pressed = true;
      dragged = false;
    } else if (state === 'dragging') dragged = true;
    else if (pressed) {
      pressed = false;
      if (!dragged) onClick();
    }
  };
}
/** A click on the column's handle folds the column to its narrowest, and the next opens it back (after this drawing of
 * the handle). */
const foldOnClick = clicks(() => queueMicrotask(toggleFold));

/** The preview's content with the tab column beside it, on the side the person chose (none along the header). */
export function TabSide(props: { children: JSX.Element }) {
  // the pointer resting on the handle: after TIP_MS a tooltip says it drags and what a click does (the handle's band
  // takes the pointer, so the tooltip is opened from its state, not its own hover)
  const tip = signal(false);
  let timer: ReturnType<typeof setTimeout> | undefined;
  const hover = (on: boolean) => {
    clearTimeout(timer);
    if (!on) return tip() && tip.set(false);
    timer = setTimeout(() => tip.set(true), TIP_MS);
  };
  const handle = (h: ResizeHandleContext) => {
    foldOnClick(h.state);
    noteHandle(h.state);
    hover(h.state === 'hovered');
    return (
      <View
        class="flex-1 self-stretch"
        testID="tabs-handle"
        tooltip={
          <Tooltip
            open={tip()}
            delay={Infinity}
            placement={tabsPlace() === 'right' ? 'left' : 'right'}
            class="rounded-(--radius-sm) bg-inverse-surface px-(--space-3) py-(--space-2)"
          >
            <Text class="text-(length:--type-body-small) leading-(--type-body-small-line) text-inverse-on-surface" testID="tabs-handle-tip">
              {folded() ? tr('preview.tabs_handle_unfold') : tr('preview.tabs_handle_fold')}
            </Text>
          </Tooltip>
        }
      />
    );
  };
  // the stage keeps STAGE_MIN beside the column: a column kept wider than the preview now has room for shows narrower
  const room = signal(0);
  const most = () => (room() ? Math.max(TAB_MIN, Math.min(TAB_MAX, room() - STAGE_MIN)) : TAB_MAX);
  const side = (s: 'left' | 'right') => (
    <ResizablePanel visible={tabsPlace() === s} size={Math.min(tabWidth(), most())} minSize={TAB_MIN} maxSize={most()} fixed class="flex">
      <If when={tabsPlace() === s}>
        <TabColumn side={s} />
      </If>
    </ResizablePanel>
  );
  return (
    <View class="flex-1 flex-row" onLayout={bind((e) => room.set(e.bounds.size.width))}>
      <ResizablePanelGroup
        axis="horizontal"
        class="flex-1"
        handleClass={H_HANDLE}
        handleAccessibilityLabel={tr('preview.tabs_resize')}
        onResize={(e) => {
          const w = tabsPlace() === 'left' ? e.sizes[0] : tabsPlace() === 'right' ? e.sizes[e.sizes.length - 1] : undefined;
          if (w !== undefined && e.sizes.length > 1) setTabs({ width: w });
        }}
        renderHandle={bind(handle)}
      >
        {side('left')}
        <ResizablePanel minSize={STAGE_MIN} class="flex">
          {props.children}
        </ResizablePanel>
        {side('right')}
      </ResizablePanelGroup>
    </View>
  );
}

/** Its pin block level with the stage's frame, --space-5 under the header; --space-5 from the panel's edge (on the
 * right, with the body's own --space-3). On the right its --space-3 and the stage's --space-5 keep it --space-7 from
 * the frame; on the left the stage's own --space-7 does (preview.tsx). */
function TabColumn(props: { side: 'left' | 'right' }) {
  return (
    <View
      class={`flex-1 gap-(--space-3) pt-(--space-5) ${props.side === 'left' ? 'pl-(--space-5)' : 'px-(--space-3)'}`}
      testID="tab-column"
      onLayout={bind((e) => liveWidth.set(e.bounds.size.width))}
    >
      <PinGrid />
      {/* a composition nested in the one in front: outlined where it is drawn while its tab is hovered or held */}
      <OpenTabs peek={(t) => peek(() => drawnOf(tabElements(t)))} />
      {/* compare mode on an agent's turn: its edits one by one, over the elements they touched, a handle between */}
      <WithEdits>
        <ElementList />
      </WithEdits>
      <ParamList />
    </View>
  );
}

/** The pinned tabs, a cell each in a grid that fits as many to a row as the column's width takes. With none, the block
 * says a tab dragged there is pinned: it stays, so nothing moves under a tab being dragged. */
function PinGrid() {
  const width = signal(0);
  const least = () => (iconsOnly() ? CELL : LABELLED_W);
  const per = () => Math.max(1, Math.floor((width() + GAP) / (least() + GAP)));
  const cellW = () => Math.max(CELL, Math.floor((width() - GAP * (per() - 1)) / per()));
  const cellH = () => (iconsOnly() ? CELL : LABELLED_H);
  const dragged = signal<string | null>(null);
  const front = () => {
    const t = tabs()[active()];
    return t ? pinKey(t) : '';
  };
  const items = (p: Pin): MenuEntries => [
    openIndex(p) < 0 && { label: tr('preview.tab_open'), icon: 'app-window', onSelect: () => openTab(p), testID: 'pin-menu-open' },
    ...tabItems({ kind: p.kind, name: p.name }),
    { type: 'separator' },
    ...pinAndPlaces({ kind: p.kind, name: p.name }),
  ];
  return (
    <View
      ref={bind((r: ViewRef) => (columnRefs().grid = r))}
      class="flex-row flex-wrap gap-(--space-2) rounded-(--radius-lg) bg-surface-container-high p-(--space-2)"
      style={{ minHeight: CELL + 2 * GAP }}
      onLayout={bind((e) => width.set(e.bounds.size.width - 2 * GAP))}
      testID="pin-grid"
    >
      <If when={!pins().length}>
        <View class="flex-1 flex-row items-center justify-center gap-(--space-2)" style={{ height: CELL }} testID="pin-empty">
          <Icon name="pin" size={16} tone="muted-foreground" />
          <If when={!iconsOnly()}>
            <Text class="min-w-0 shrink truncate text-(length:--type-body-small) leading-(--type-body-small-line) text-muted-foreground">
              {tr('preview.pin_here')}
            </Text>
          </If>
        </View>
      </If>
      {pins().map((p) => {
        const key = pinKey(p);
        const drag = pinDrag(p, dragged);
        const mine = spot(`pin-${key}`, undefined, { drag });
        return (
          <View
            ref={bind((r: ViewRef) => {
              columnRefs().cells.set(key, r);
              mine?.(r);
            })}
            style={{ width: cellW(), height: cellH() }}
            testID={`pin-${p.kind}-${p.name}`}
          >
            <DragHandle drag={drag} class="flex-1">
              <TabMenu items={() => items(p)} grow>
                <TabPeek t={p} placement={tabsPlace() === 'right' ? 'left' : 'right'} off={tabMenuOpen()} grow>
                  <Press
                    onPress={() => openTab(p)}
                    selected={front() === key}
                    class={`flex-1 items-center justify-center gap-(--space-1) rounded-(--radius) px-(--space-1) ${dragged() === key ? 'bg-secondary-container' : front() === key ? 'bg-surface-container-lowest' : 'hover:bg-accent'}`}
                    accessibilityLabel={tabTitle(p)}
                    testID={`pin-handle-${p.kind}-${p.name}`}
                  >
                    <Icon name={tabIcon(p)} size={20} tone={tabTone(p, front() === key)} />
                    {/* its name under it, two lines at most; the tooltip says it whole */}
                    <If when={!iconsOnly()}>
                      <Text
                        class={`line-clamp-2 text-center text-(length:--type-label-small) leading-(--type-label-small-line) ${front() === key ? 'font-medium text-foreground' : 'text-muted-foreground'}`}
                        testID={`pin-name-${p.kind}-${p.name}`}
                      >
                        {tabTitle(p)}
                      </Text>
                    </If>
                  </Press>
                </TabPeek>
              </TabMenu>
            </DragHandle>
          </View>
        );
      })}
    </View>
  );
}

/** A pin dragged: within the grid it goes where it is let go; over the open tabs it is unpinned and goes in there as an
 * open tab, at the spot it is let go. */
function pinDrag(p: Pin, dragged: { set: (k: string | null) => void }): DragMoves {
  const key = pinKey(p);
  let grid: Box | null = null;
  let list: Box | null = null;
  let cells: Box[] = [];
  // the open tabs shown down the column (not the pinned ones), by key, and their boxes
  let shown: string[] = [];
  let rows: Box[] = [];
  const follow = (at: { x: number; y: number }) => {
    dragAt.set(at);
    if (inside(grid, at)) {
      const { bar } = gridSlot(cells, at);
      return dropAt.set({ ...grid!, label: tr('layout.drop_move', { me: tabTitle(p) }), bar: bar ?? { x: grid!.x + 4, y: grid!.y + 4, w: 4, h: grid!.h - 8 } });
    }
    if (inside(list, at)) {
      const { bar } = slotAmong(
        rows.map((r) => ({ x: r.y, w: r.h })),
        at.y,
        list!.y + 2,
      );
      return dropAt.set({ ...list!, label: tr('preview.tab_unpin'), bar: { x: list!.x + 8, y: bar - 2, w: list!.w - 16, h: 4 } });
    }
    dropAt.set(null);
  };
  const end = (at: { x: number; y: number }, cancelled: boolean) => {
    batch(() => {
      draggingTab.set(null);
      dragged.set(null);
      dropAt.set(null);
      dragAt.set(null);
    });
    if (cancelled) return;
    if (inside(grid, at)) return pin(p, gridSlot(cells, at).index);
    if (!inside(list, at)) return;
    const k = slotAmong(
      rows.map((r) => ({ x: r.y, w: r.h })),
      at.y,
    ).index;
    unpin(p);
    openTab(p);
    const from = openIndex(p);
    const rest = tabs()
      .map(pinKey)
      .filter((x) => x !== key);
    const before = shown[k];
    const to = before ? rest.indexOf(before) : shown.length ? rest.indexOf(shown[shown.length - 1]!) + 1 : rest.length;
    if (from >= 0) moveTab(from, to < 0 ? rest.length : to);
  };
  return {
    grant: (e) => {
      draggingTab.set({ icon: tabIcon(p), title: tabTitle(p) });
      dragged.set(key);
      dragAt.set({ x: e.pageX, y: e.pageY });
      const refs = columnRefs();
      const others = pins().filter((q) => pinKey(q) !== key);
      const pinnedKeys = new Set(pins().map(pinKey));
      shown = tabs()
        .map(pinKey)
        .filter((k) => !pinnedKeys.has(k));
      const w = here();
      void Promise.all([
        boxOf(refs.grid),
        boxOf(refs.list),
        ...others.map((q) => boxOf(refs.cells.get(pinKey(q)))),
        ...shown.map((k) => boxOf(refs.tabs.get(k))),
      ]).then(([g, l, ...b]) =>
        w.run(() => {
          if (!draggingTab()) return;
          grid = g;
          list = l;
          cells = b.slice(0, others.length).flatMap((c) => (c ? [c] : []));
          // a tab not drawn (out of the column's view) is left out, with its key
          const drawn = b.slice(others.length).map((c, j) => [c, shown[j]!] as const);
          rows = drawn.flatMap(([c]) => (c ? [c] : []));
          shown = drawn.flatMap(([c, k]) => (c ? [k] : []));
          follow(untracked(dragAt) ?? { x: e.pageX, y: e.pageY });
        }),
      );
    },
    move: (e) => follow({ x: e.pageX, y: e.pageY }),
    release: (e) => end({ x: e.pageX, y: e.pageY }, false),
    cancel: (e) => end({ x: e.pageX, y: e.pageY }, true),
  };
}
