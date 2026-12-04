// The open tabs (compositions, assets, references, compare views, media and docs), browser style. They sit in a column
// down the preview's left side, or (a setting kept on this device) along the preview's header.
import { batch, computed, effect, platform, Scroll, signal, Text, untracked, View, type JSX, type ScrollRef, type ViewRef } from 'nsh';
import { Button as Press, ContextMenu, MenuItem as MenuRow } from 'nsh/base';
import { Menu } from 'nsh/desktop';
import { t as tr } from 'nsh/i18n';
import { Picker } from '../ui/select';
import { spot } from '../ui/spot';
import { Hint, IconButton } from '../ui/button';
import { Icon, type IconName, type Tone } from '../ui/icon';
import { LOOK, kindLabel, type Label } from '../ui/labels';
import { compositionIcon, compositionLabel } from './labels';
import { active, closeOtherTabs, closeTab, closeTabsRight, info, openTab, references, switchTab, tabs, type Tab } from '../store';
import { dragAt, draggingTab, dropAt } from '../panels';
import { DragHandle, slotAmong, type DragMoves } from '../ui/panel';
import { openFormat } from './format';
import { setTabs, tabNames, tabsLayout } from './tab-layout';
import { bind, here, scoped } from '../scope';

const KIND_NAME = (k: Tab['kind']) => tr(`preview.kind.${k}`);
const KIND_ICON: Record<Tab['kind'], IconName> = {
  composition: 'clapperboard',
  asset: 'shapes',
  reference: 'video',
  compare: 'git-compare',
  media: 'image',
  doc: 'file-code',
};
/** A doc tab's icon, by what it shows: a rule, a skill, a code file, a layer's source. */
const DOC_ICON: Record<string, IconName> = { rule: 'ruler', skill: 'slash', code: 'file-code', layer: 'component', tokens: 'swatch-book' };
/** A picture or a sound under media/, by its file's extension. */
export const isSound = (path: string) => /\.(mp3|wav|m4a|aac|ogg|flac|opus)$/i.test(path);
const tabIcon = (t: Tab): IconName =>
  t.kind === 'composition'
    ? compositionIcon(t.name)
    : t.kind === 'media'
      ? isSound(t.name)
        ? 'mic'
        : 'image'
      : t.kind === 'doc'
        ? (DOC_ICON[t.name.split(':')[0]] ?? 'file-code')
        : KIND_ICON[t.kind];

/** A tab's icon colour: a composition's label, a video, picture or sound's kind (ui/labels.ts). */
const tabLabel = (t: Tab): Label | undefined =>
  t.kind === 'composition'
    ? compositionLabel(t.name)
    : t.kind === 'reference'
      ? kindLabel('video')
      : t.kind === 'media'
        ? kindLabel(isSound(t.name) ? 'audio' : 'image')
        : undefined;
const tabTone = (t: Tab, active: boolean): Tone => {
  const l = tabLabel(t);
  return l ? LOOK[l].ink : active ? 'primary' : 'muted-foreground';
};

// a tab's right-click menu, as in a browser: close it, the others, or the ones to its right
type TabMenuItem = { label: string; disabled?: boolean; onSelect: () => void };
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
  { label: tr('preview.tab_close'), onSelect: () => closeTab(i) },
  { label: tr('preview.tab_close_others'), disabled: tabs().length < 2, onSelect: () => closeOtherTabs(i) },
  { label: tr('preview.tab_close_right'), disabled: i >= tabs().length - 1, onSelect: () => closeTabsRight(i) },
  // the tab bar's own menu moves the tabs between the preview's side and its header, as its button does
  tabsLayout() === 'vertical'
    ? { label: tr('preview.tabs_horizontal'), onSelect: () => setTabs({ layout: 'horizontal' }) }
    : { label: tr('preview.tabs_vertical'), onSelect: () => setTabs({ layout: 'vertical' }) },
];

// a tab's drawn menu is open: its hint stays away, or it covers the menu and takes the first Escape
const tabMenuOpen = scoped(false);
// the desktop's own menu: the hint stays away while it is open too, or it shows beside the menu
const popTabMenu = (i: number, at: { x: number; y: number }) => {
  tabMenuOpen.set(true);
  void Promise.resolve(Menu.popup(tabMenu(i), at)).finally(() => tabMenuOpen.set(false));
};
/** Wraps a tab: on the web, where `Menu.popup` does nothing, its right click opens the same items drawn by the app. */
function TabMenu(props: { items: () => TabMenuItem[]; grow?: boolean; children: JSX.Element }) {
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

/** The tab bar's own switch between the column down the preview's side and the strip along its header. */
function LayoutSwitch() {
  const vertical = () => tabsLayout() === 'vertical';
  return (
    <IconButton
      icon={vertical() ? 'panel-top' : 'panel-left'}
      label={vertical() ? tr('preview.tabs_horizontal') : tr('preview.tabs_vertical')}
      size="sm"
      onPress={() => setTabs({ layout: vertical() ? 'horizontal' : 'vertical' })}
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
  const title = (t: Tab) =>
    t.kind === 'composition'
      ? (info()?.compositions.find((c) => c.name === t.name)?.title ?? t.name)
      : t.kind === 'reference'
        ? (references().find((r) => r.path === t.name)?.name ?? t.name)
        : t.kind === 'compare'
          ? (t.compare?.title ?? tr('preview.kind.compare'))
          : t.kind === 'media'
            ? t.name.slice(t.name.lastIndexOf('/') + 1)
            : t.kind === 'doc'
              ? docTitle(t.name)
              : t.name;
  /** Whether tab `i` shows its name: down the column always; along the header the one in front, or all when asked. */
  const named = (i: number) => v || i === active() || tabNames();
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
    type Box = { x: number; y: number; w: number; h: number };
    let boxes: Box[] = [];
    let area: Box | null = null;
    let x0 = 0;
    const box = async (r: ViewRef | undefined) => {
      const m = await r?.measure().catch(() => null);
      return m ? { x: m.pagePosition.x, y: m.pagePosition.y, w: m.bounds.size.width, h: m.bounds.size.height } : null;
    };
    // the others' spans along the strip as they are now: measured when the drag starts, moved by however far it scrolled since
    const others = () => boxes.flatMap((b, j) => (j === i ? [] : [{ x: (v ? b.y : b.x) - (x() - x0), w: v ? b.h : b.w }]));
    const slot = (p: { x: number; y: number }) => slotAmong(others(), along(p));
    const follow = (p: { x: number; y: number }) => {
      dragAt.set(p);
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
      const to = cancelled || !area ? null : slot(p).index;
      batch(() => {
        draggingTab.set(null);
        dragged.set(null);
        dropAt.set(null);
        dragAt.set(null);
      });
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
        void Promise.all([box(row), ...tabs().map((_, j) => box(tabRefs[j]))]).then(([r, ...b]) =>
          w.run(() => {
            if (!draggingTab()) return;
            area = r;
            boxes = b.map((v) => v ?? { x: 0, y: 0, w: 0, h: 0 });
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
      class={v ? 'flex-1 gap-(--space-1)' : 'flex-1 flex-row items-center gap-(--space-1)'}
      ref={(r: ViewRef) => (row = r)}
      testID={`tabs-${v ? 'vertical' : 'horizontal'}`}
    >
      <If when={!v && x() > 1}>
        <IconButton icon="chevron-left" label={tr('preview.tabs_back')} size="sm" onPress={() => byHand(x() - view() * 0.8)} testID="tabs-back" />
      </If>
      <Scroll
        horizontal={!v}
        class="flex-1"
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
            const drag = tabDrag(i);
            // the guide (and a test's picture of a held drag) drags a tab by the same handlers as a hand
            const mine = spot(`tab-${t.kind}-${t.name}`, undefined, { drag });
            return (
              <View
                // along the header a tab is at most 15rem wide: a long name (a compare tab's title is a whole sentence)
                // ends in … and shows whole on hover; down the column it takes the column's width
                class={`h-9 flex-row items-center rounded-(--radius-full) ${v ? 'w-full' : 'max-w-60'} ${named(i) ? 'pr-(--space-2)' : ''} ${dragged() === i ? 'bg-secondary-container' : i === active() ? 'bg-surface-container-lowest' : 'hover:bg-accent'}`}
                testID={`tab-${t.kind}-${t.name}`}
                ref={(r: ViewRef) => {
                  tabRefs[i] = r;
                  mine?.(r);
                }}
                onLayout={bind(
                  (e) => (edges[i] = v ? { at: e.bounds.origin.y, size: e.bounds.size.height } : { at: e.bounds.origin.x, size: e.bounds.size.width }),
                )}
              >
                {/* a finger swipes the strip to scroll it, so only a mouse drags a tab */}
                <DragHandle drag={drag} movable={() => platform.desktop} class={v ? 'min-w-0 flex-1' : 'min-w-0 shrink'}>
                  <TabMenu items={() => tabMenu(i)} grow={v}>
                    <Press
                      onPress={() => switchTab(i)}
                      onContextMenu={platform.os === 'web' ? undefined : (e) => popTabMenu(i, e.pagePosition)}
                      selected={i === active()}
                      class={`h-9 min-w-0 flex-row items-center gap-(--space-2) ${v ? 'flex-1' : 'shrink'} ${named(i) ? 'pl-(--space-4) pr-(--space-2)' : 'px-(--space-3)'}`}
                      accessibilityLabel={`${KIND_NAME(t.kind)} ${title(t)}`}
                      tooltip={<Hint off={tabMenuOpen()}>{title(t)}</Hint>}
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
      <If
        when={v}
        else={
          <>
            {add()}
            <LayoutSwitch />
          </>
        }
      >
        <View class="flex-row items-center justify-between">
          {add()}
          <LayoutSwitch />
        </View>
      </If>
    </View>
  );
}

/** A doc tab's title: a skill as its /name, a code file by its file name, a rule by its id. */
export const docTitle = (item: string) => {
  const [kind, ...rest] = item.split(':');
  const name = rest.join(':');
  if (kind === 'layer') return name.slice(name.lastIndexOf('#') + 1);
  if (kind === 'tokens') return tr('tokens.own_set');
  return kind === 'skill' ? '/' + name : kind === 'code' ? name.slice(name.lastIndexOf('/') + 1) : name;
};
