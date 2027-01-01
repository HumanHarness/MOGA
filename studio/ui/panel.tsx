// A panel: a rounded tonal block on the window's background, a header of one fixed height (an icon and a label that
// say what it is for, then its tabs or actions) and a body that takes the rest. Every panel in the window is one of
// these, so gaps, header heights and colors stay the same everywhere and follow the theme.
import { inContent, uiZoom } from './zoom';
import { fitHeader } from './header-fit';
import { computed, createMotion, effect, platform, reduceMotion, signal, Scroll, Text, untracked, View, type JSX, type ViewRef } from 'nsh';
import { ARROW, dragCursor } from './cursors';
import { Button as Press, Popover, Tooltip } from 'nsh/base';
import { RightMenu, type MenuEntry } from './menu';
import { ButtonWords, Hint, IconButton } from './button';
import { Enter, SPRING } from './motion';
import {
  canPopOut,
  canTab,
  dockBack,
  dragAt,
  draggingPanel,
  dropAt,
  flashing,
  hide,
  isFloating,
  isOpen,
  moveOnRail,
  open,
  panelGuide,
  panels,
  place,
  placeOf,
  popOut,
  railPanels,
  setOnRail,
  shownPlaces,
  type Drop,
  type Edge,
  type HeaderGroup,
} from '../panels';
import { Icon, type IconName } from './icon';
import { bind, here, perScope, scoped } from '../scope';
import { clearHover } from '../features/element-hover';
import { InPanel, spot } from './spot';
import { t as tr } from 'nsh/i18n';
import { carrying } from './carrying';

/** A panel's block. `id` (else the panel it is drawn in) lets it flash when its rail switch is pressed while it shows. */
/** `square`: it fills the window to its corners (the preview over the whole screen). */
export function Panel(props: { children?: JSX.Element; testID?: string; id?: string; square?: boolean }) {
  const id = props.id ?? InPanel();
  return (
    <View class={`flex-1 overflow-hidden bg-surface-container-low ${props.square ? '' : 'rounded-(--radius-lg)'}`} testID={props.testID}>
      {props.children}
      {id ? <Flash id={id} /> : null}
    </View>
  );
}

/** Over the whole panel, letting the pointer through: a primary tint that blinks twice when the panel is asked for while
 * it already shows, so the eye finds it; once, more softly, with reduced motion. */
function Flash(props: { id: string }) {
  const m = createMotion({ initial: { opacity: 0 } });
  const seen = untracked(flashing)?.n ?? 0;
  effect(() => {
    const f = flashing();
    if (!f || f.id !== props.id || f.n === seen) return;
    void m.play(reduceMotion() ? { keyframes: { opacity: [0, 0.6, 0] }, duration: 600 } : { keyframes: { opacity: [0, 1, 0.15, 1, 0] }, duration: 900 });
  });
  return <View class="absolute inset-0 bg-primary/25" style={{ ...m.style, pointerEvents: 'none' }} testID={`flash-${props.id}`} />;
}

type Tab = { id: string; icon: IconName; title: string };

type MenuSection = (close: () => void) => JSX.Element;

function HeaderMore(props: {
  footer?: MenuSection;
  handle: string;
  hiddenTabs: Tab[];
  groups: HeaderGroup[];
  folded: (index: number) => boolean;
  select: (id: string) => void;
}) {
  const list = signal(false);
  return (
    <Popover
      open={list()}
      onOpenChange={({ open: o }) => list.set(o)}
      placement="bottom"
      align="end"
      margin={8}
      offset={6}
      popupClass="rounded-(--radius-lg) bg-surface-container-high p-(--space-3) shadow-lg"
      trigger={
        <View
          class="ml-(--space-2) h-8 w-8 items-center justify-center rounded-(--radius-full) hover:bg-accent"
          accessibilityLabel={tr('rail.more')}
          tooltip={<Hint off={list()}>{tr('rail.more')}</Hint>}
          ref={spot(`header-more-${props.handle}`)}
          testID={`header-more-${props.handle}`}
        >
          <Icon name="ellipsis" size={18} tone="foreground" />
        </View>
      }
    >
      <Scroll class={props.footer ? 'max-h-40' : 'max-h-96'} contentClass="gap-(--space-2)" testID={`header-menu-${props.handle}`}>
        <If when={props.hiddenTabs.length > 0}>
          <Text class="text-(length:--type-label-medium) text-muted-foreground">{tr('settings.section.panels')}</Text>
          {props.hiddenTabs.map((t) => (
            <Handle
              id={t.id}
              icon={t.icon}
              title={t.title}
              onPress={() => {
                list.set(false);
                props.select(t.id);
              }}
            />
          ))}
        </If>
        {props.groups.map((g, i) => (
          <If when={props.folded(i)}>
            <View class="flex-row items-center gap-(--space-3)">
              <ButtonWords.Provider value={!!g.words}>{(g.menu ?? g.render)()}</ButtonWords.Provider>
            </View>
          </If>
        ))}
      </Scroll>
      <If when={list() && props.footer}>{props.footer?.(() => list.set(false))}</If>
    </Popover>
  );
}

export function PanelHeader(props: {
  handle: string;
  icon: IconName;
  title: string;
  stack?: Tab[];
  groups?: HeaderGroup[];
  footer?: MenuSection;
  end?: () => JSX.Element;
  floating?: boolean;
}) {
  const key = props.stack?.[0]?.id ?? props.handle;
  const tabs = () => props.stack ?? [];
  const groups = props.groups ?? [];
  const room = signal(0);
  const title = signal(0);
  const widths = groups.map(() => signal(0));
  const compactWidths = groups.map((g) => signal(g.compact?.width ?? 0));
  const shown = (g: HeaderGroup) => g.when?.() ?? true;
  const fit = computed(() =>
    fitHeader(
      room() || Infinity,
      title(),
      tabs().length,
      groups.map((g, i) => ({
        width: shown(g) && widths[i]!() ? widths[i]!() + 4 : 0,
        compact: g.compact && compactWidths[i]!() + 4,
        priority: g.priority,
        pinned: g.pinned,
      })),
      !!props.footer,
    ),
  );
  const folded = (i: number) => fit().modes[i] === 'more';
  const more = () => fit().more;

  let tabRow: ViewRef | undefined;
  const select = (id: string) => {
    if (id === props.handle) return;
    if (!reduceMotion()) tabRow?.animateLayout({ type: 'spring', ...SPRING.spatialFast });
    open(id);
  };
  const controls = (leading: boolean) =>
    groups.map((g, i) =>
      !!g.leading === leading ? (
        <If when={shown(g) && !folded(i)}>
          <If
            when={fit().modes[i] === 'compact'}
            else={
              <View
                class={widths[i]!() ? 'ml-(--space-2) shrink-0 flex-row items-center' : 'shrink-0 flex-row items-center'}
                onLayout={(e) => widths[i]!.set(e.bounds.size.width)}
              >
                {g.render()}
              </View>
            }
          >
            <View class="ml-(--space-2) shrink-0 flex-row items-center" onLayout={(e) => compactWidths[i]!.set(e.bounds.size.width)}>
              {g.compact?.render()}
            </View>
          </If>
        </If>
      ) : null,
    );

  return (
    <View
      ref={bind((r: ViewRef) => refs().headers.set(key, r))}
      class={`h-(--panel-header) shrink-0 flex-row items-center ${props.footer ? 'px-(--space-2)' : 'px-(--space-5)'} ${dropAt()?.header === key ? 'bg-primary/25' : ''}`}
      testID={`header-${key}`}
    >
      <View class="min-w-0 flex-1 flex-row items-center" onLayout={(e) => room.set(e.bounds.size.width)}>
        <View
          ref={(r: ViewRef) => (tabRow = r)}
          class="shrink-0 flex-row items-center gap-(--space-1)"
          onLayout={(e) => {
            if (!fit().compact) title.set(e.bounds.size.width);
          }}
          testID={tabs().length > 1 ? `tabs-${key}` : undefined}
        >
          {tabs().length > 1 ? (
            tabs().map((t) => (
              <If when={t.id === props.handle || !fit().hideTabs}>
                <Handle
                  id={t.id}
                  icon={t.icon}
                  title={t.title}
                  front={t.id === props.handle}
                  compact={t.id !== props.handle || fit().compact}
                  tab
                  onPress={() => select(t.id)}
                />
              </If>
            ))
          ) : (
            <Handle id={props.handle} icon={props.icon} title={props.title} front compact={fit().compact} />
          )}
        </View>
        {controls(true)}
        <View class="flex-1" />
        {controls(false)}
        <If when={more()}>
          <HeaderMore
            handle={props.handle}
            footer={props.footer}
            hiddenTabs={fit().hideTabs ? tabs().filter((t) => t.id !== props.handle) : []}
            groups={groups}
            folded={folded}
            select={select}
          />
        </If>
      </View>
      {props.end?.()}
      {props.floating ? (
        <IconButton icon="panels-top-left" label={tr('layout.dock_back')} size="sm" onPress={() => dockBack(props.handle)} testID={`dock-${props.handle}`} />
      ) : null}
    </View>
  );
}

/** A panel's icon and title: dragged, it moves the panel (to another place's header as a tab, beside a place, or to
 * the window's edge); pressed, `onPress`; right-clicked, a menu that plays the panel's guide (how it is used with a
 * mouse, a touchpad or a finger), closes it and makes the same moves. `compact`: the icon alone. */
function Handle(props: { id: string; icon?: IconName; title?: string; front?: boolean; compact?: boolean; tab?: boolean; onPress?: () => void }) {
  const name = () => (
    <Text
      class={`text-(length:--type-title-small) leading-(--type-title-small-line) font-semibold ${
        props.tab && props.front ? 'text-on-secondary-container' : props.front ? 'text-foreground' : 'text-muted-foreground'
      }`}
    >
      {props.title}
    </Text>
  );
  const hint = () => (props.front ? tr('layout.handle_front') : tr('layout.handle_back'));
  // the guide points at a panel's handle (where its right-click menu closes it)
  const mine = spot(`handle-${props.id}`);
  const handle = (
    <DragSource id={props.id}>
      <Press
        ref={bind((r: ViewRef) => {
          refs().handles.set(props.id, r);
          mine?.(r);
        })}
        onPress={props.onPress}
        class={`h-8 flex-row items-center overflow-hidden ${
          props.tab
            ? `gap-(--space-2) rounded-(--radius-full) px-(--space-3) ${props.front ? 'bg-secondary-container' : 'hover:bg-accent'}`
            : 'gap-(--space-3) rounded-(--radius-sm) px-(--space-2) hover:bg-accent'
        } ${draggingPanel() === props.id ? 'bg-secondary-container' : ''}`}
        accessibilityLabel={tr('common.label_hint', { label: props.title ?? '', hint: hint() })}
        tooltip={
          <Tooltip class="rounded-(--radius-sm) bg-inverse-surface px-(--space-3) py-(--space-2)" delay={600} disabled={carrying()}>
            <Text class="text-(length:--type-body-small) leading-(--type-body-small-line) text-inverse-on-surface">
              {props.compact ? tr('common.label_hint', { label: props.title ?? '', hint: hint() }) : hint()}
            </Text>
          </Tooltip>
        }
        testID={`handle-${props.id}`}
      >
        {props.icon ? (
          <Icon name={props.icon} size={18} tone={props.tab && props.front ? 'on-secondary-container' : props.front ? 'foreground' : 'muted-foreground'} />
        ) : null}
        <If when={!!props.title && !props.compact}>{props.tab ? <Enter from="fade">{name()}</Enter> : name()}</If>
      </Press>
    </DragSource>
  );
  return <RightMenu items={() => placeMenu(props.id)}>{handle}</RightMenu>;
}

/** On a touch screen a drag waits for a sideways move and fails on an up-or-down one; a mouse drags any way. */
const DRAG_SIDEWAYS = platform.desktop ? undefined : { activeOffsetX: 10, failOffsetY: 10 };
/** Down a column the drag's own axis is up and down: a vertical move starts it, a sideways one fails it. */
const DRAG_UPDOWN = platform.desktop ? undefined : { activeOffsetY: 10, failOffsetX: 10 };

/** What moves a panel when dragged: its header's handle (or a tab), or its switch on the rail. A move past a few
 * points claims the pointer from the press inside; from then on it is a drag, and the window shows where it lands. */
export function DragSource(props: { id: string; movable?: boolean; children?: JSX.Element }) {
  // a popped-out panel's window has no layout to drop into: it docks back from its menu
  return (
    <DragHandle drag={panelDrag(props.id)} movable={() => props.movable !== false && !isFloating(props.id)}>
      {props.children}
    </DragHandle>
  );
}

type At = { pageX: number; pageY: number };
/** What a drag does, from the pointer's points in the window: starts, follows, lands, or is called off. */
export type DragMoves = { grant: (e: At) => void; move: (e: At) => void; release: (e: At) => void; cancel: (e: At) => void };
/** What drags something by a handle: a panel (its header, a tab, its rail switch) or a preview tab down its column. A
 * move past a few points claims the pointer from the press inside, so a click stays a click. */
export function DragHandle(props: { drag: DragMoves; movable?: () => boolean; axis?: 'x' | 'y'; class?: string; children?: JSX.Element }) {
  const held = signal(false);
  return (
    <View
      class={props.class}
      // it can be picked up and moved: the hand, closed while it is
      style={{ cursor: (props.movable?.() ?? true) ? dragCursor(held()) : ARROW }}
      // a finger starts a drag only by moving along its axis: sideways on the rail (or a header), so a swipe up or down
      // scrolls it; up and down in the preview's tab column, the way its tabs go
      panActivation={props.axis === 'y' ? DRAG_UPDOWN : DRAG_SIDEWAYS}
      onMoveShouldSetResponderCapture={(_, g) => (props.movable?.() ?? true) && Math.hypot(g.dx, g.dy) > 4 * uiZoom()}
      // the window's points into the content's, under the interface zoom (the guide calls drag with the content's)
      onResponderGrant={(e) => {
        held.set(true);
        props.drag.grant(inContent(e));
      }}
      onResponderMove={(e) => props.drag.move(inContent(e))}
      onResponderRelease={(e) => {
        held.set(false);
        props.drag.release(inContent(e));
      }}
      onResponderTerminate={(e) => {
        held.set(false);
        props.drag.cancel(inContent(e));
      }}
    >
      {props.children}
    </View>
  );
}

/** A resize handle's line between two parts side by side (H) or one over another (V): the layout's and the tab column's. */
export const H_HANDLE = 'w-0.5 rounded-(--radius-full) group-hover:bg-primary/40 group-active:bg-primary';
export const V_HANDLE = 'h-0.5 rounded-(--radius-full) group-hover:bg-primary/40 group-active:bg-primary';

/** Where something dropped at `x` goes in among a row of tabs (left to right): before the first whose middle is right
 * of it, with the bar drawn in the gap there. Panels in a header and preview tabs in their strip share it. */
export function slotAmong(rects: { x: number; w: number }[], x: number, start = x) {
  const index = rects.filter((r) => r.x + r.w / 2 < x).length;
  const before = rects[index - 1];
  return { index, bar: before ? before.x + before.w + 2 : (rects[0]?.x ?? start) - 2 };
}

/** Dragging panel `id` by its handle, from the pointer's points in the window: the same code for a hand and the guide. */
export function panelDrag(id: string): DragMoves {
  return {
    grant: (e: { pageX: number; pageY: number }) => {
      clearHover();
      draggingPanel.set(id);
      const w = here();
      void measure().then(() => w.run(() => follow({ x: e.pageX, y: e.pageY })));
      follow({ x: e.pageX, y: e.pageY });
    },
    move: (e: { pageX: number; pageY: number }) => follow({ x: e.pageX, y: e.pageY }),
    release: (e: { pageX: number; pageY: number }) => drop(id, { x: e.pageX, y: e.pageY }, false),
    cancel: (e: { pageX: number; pageY: number }) => drop(id, { x: e.pageX, y: e.pageY }, true),
  };
}

const SIDE = (e: Edge) => tr(`layout.side.${e}`);
const WINDOW = (e: Edge) => tr(`layout.window.${e}`);
/** The panel's guide, first in its right-click menu, when it has one. `pre` starts the drawn rows' test ids (`rail-`). */
function guideItems(id: string, pre = ''): MenuEntry[] {
  return panelGuide.has(id)
    ? [
        { label: tr('guide.panel.open', { name: titleOf(id) }), icon: 'info', onSelect: () => panelGuide.start(id), testID: `${pre}panel-guide-${id}` },
        { type: 'separator' },
      ]
    : [];
}

/** What a right click offers: the panel's guide, then its moves: into another place as a tab, beside a place, to the
 * window's edge, into a window of its own, or away. A popped-out panel's: back into the main window, or away. */
export function placeMenu(id: string): MenuEntry[] {
  if (isFloating(id)) return [...guideItems(id), dockItem(id), { type: 'separator' }, closeItem(id)];
  return [...guideItems(id), closeItem(id), ...popItems(id), { type: 'separator' }, ...moveItems(id)];
}

/** What a rail switch's right click offers: the panel's guide, then opening it (closing it while it shows), a window of
 * its own (or back from one), and the header's moves. `shown` and `onOpen` let the rail say what showing is (from
 * Settings no panel shows, and opening one leaves Settings). */
export function railMenu(id: string, shown: () => boolean = () => isOpen(id), onOpen: () => void = () => open(id)): MenuEntry[] {
  const toggle: MenuEntry = shown() ? closeItem(id, 'rail-') : { label: tr('layout.open'), icon: 'eye', onSelect: onOpen, testID: `rail-open-${id}` };
  const along: MenuEntry[] = railMoves(id).map((m) => ({
    label: m.label,
    icon: m.key === 'up' ? 'arrow-up' : 'arrow-down',
    onSelect: m.run,
    testID: `rail-move-${m.key}-${id}`,
  }));
  // off the rail: the switch goes and its panel closes; the rail's blank space puts it back (pinned ones always stay)
  const off: MenuEntry[] = railPanels().some((p) => p.id === id)
    ? [{ label: tr('rail.hide_switch'), icon: 'eye-off', onSelect: () => setOnRail(id, false), testID: `rail-off-${id}` }]
    : [];
  if (isFloating(id)) return [...guideItems(id, 'rail-'), toggle, dockItem(id), { type: 'separator' }, ...along, ...off];
  return [...guideItems(id, 'rail-'), toggle, ...popItems(id), { type: 'separator' }, ...along, ...off, { type: 'separator' }, ...moveItems(id)];
}

/** A rail switch's moves along the rail, a spot up or down: what a keyboard or a screen reader has where a hand drags. */
export function railMoves(id: string): { key: 'up' | 'down'; label: string; run: () => void }[] {
  const at = railPanels().findIndex((p) => p.id === id);
  if (at < 0) return [];
  return [
    ...(at > 0 ? [{ key: 'up' as const, label: tr('rail.move_up'), run: () => moveOnRail(id, at - 1) }] : []),
    ...(at < railPanels().length - 1 ? [{ key: 'down' as const, label: tr('rail.move_down'), run: () => moveOnRail(id, at + 1) }] : []),
  ];
}

const closeItem = (id: string, pre = ''): MenuEntry => ({ label: tr('layout.hide'), icon: 'x', onSelect: () => hide(id), testID: `${pre}close-${id}` });
const dockItem = (id: string): MenuEntry => ({ label: tr('layout.dock_back'), icon: 'app-window', onSelect: () => dockBack(id) });
const popItems = (id: string): MenuEntry[] => (canPopOut(id) ? [{ label: tr('layout.pop_out'), icon: 'external-link', onSelect: () => popOut(id) }] : []);
const BESIDE: Record<Edge, IconName> = { left: 'panel-left', right: 'panel-right', top: 'panel-top', bottom: 'panel-bottom' };
const EDGE_ICON: Record<'left' | 'right' | 'bottom', IconName> = {
  left: 'arrow-left-to-line',
  right: 'arrow-right-to-line',
  bottom: 'arrow-down-to-line',
};
/** Into another place as a tab, beside a place, to the window's edge. */
function moveItems(id: string): MenuEntry[] {
  const others = shownPlaces().filter((p) => !p.place.tabs.includes(id) || p.place.tabs.length > 1);
  const near = (p: (typeof others)[number]) => p.place.tabs.find((x) => x !== id)!;
  const none: MenuEntry[] = [{ label: tr('layout.no_other_panels'), icon: 'info', disabled: true }];
  const panelIcon = (p: (typeof others)[number]): IconName => p.icon ?? 'app-window';
  const tabs = others.filter((p) => !p.place.tabs.includes(id) && canTab(id, near(p)));
  return [
    {
      label: tr('layout.menu_tab'),
      icon: 'panels-top-left',
      submenu: tabs.length ? tabs.map((p) => ({ label: p.title, icon: panelIcon(p), onSelect: () => place(id, { near: near(p), where: 'tab' }) })) : none,
    },
    ...(['left', 'right', 'top', 'bottom'] as Edge[]).map((e) => ({
      label: tr('layout.menu_beside', { side: SIDE(e) }),
      icon: BESIDE[e],
      submenu: others.length ? others.map((p) => ({ label: p.title, icon: panelIcon(p), onSelect: () => place(id, { near: near(p), where: e }) })) : none,
    })),
    { type: 'separator' },
    ...(['left', 'right', 'bottom'] as const).map((e) => ({
      label: tr('layout.menu_edge', { edge: WINDOW(e) }),
      icon: EDGE_ICON[e],
      onSelect: () => place(id, { edge: e }),
    })),
  ] as MenuEntry[];
}

// ---------------------------------------------------------------- where a drop lands
// measured when a drag starts: every header (by its first tab), every tab's handle, every place's body, the layout's
// area. A drop over a header goes in as a tab between the tabs it is between; over a body, on the side it is nearest
// (its middle: a tab); within EDGE of the layout's edge, a whole column or row there. Over the rail, a panel's switch
// goes in between the switches it is between.
type Rect = { id: string; x: number; y: number; w: number; h: number };
/** A window's layout as drawn: its headers (by first tab), its tabs' handles, where each place is drawn (its first tab
 * → its view), each part of a split (`<split id>:<index>` → its view, so where two meet can take a drop) and the
 * layout's whole area (right of the rail). */
export const refs = perScope(() => ({
  headers: new Map<string, ViewRef>(),
  handles: new Map<string, ViewRef>(),
  bodies: new Map<string, ViewRef>(),
  parts: new Map<string, ViewRef>(),
  area: null as ViewRef | null,
  /** The rail, and each switch on it a person can move (by panel id). */
  rail: null as ViewRef | null,
  /** The logo at the rail's top: while a panel is moved, the place that closes it. */
  home: null as ViewRef | null,
  switches: new Map<string, ViewRef>(),
}));
type Seen = { headers: Rect[]; handles: Rect[]; bodies: Rect[]; parts: Rect[]; area: Rect | null; rail: Rect | null; home: Rect | null; switches: Rect[] };
const seen = scoped<Seen>({ headers: [], handles: [], bodies: [], parts: [], area: null, rail: null, home: null, switches: [] });
async function rect(id: string, r: ViewRef): Promise<Rect | null> {
  const m = await r.measure().catch(() => null);
  return m && m.bounds.size.width > 0 ? { id, x: m.pagePosition.x, y: m.pagePosition.y, w: m.bounds.size.width, h: m.bounds.size.height } : null;
}
const all = async (of: Map<string, ViewRef>) => (await Promise.all([...of].map(([id, r]) => rect(id, r)))).filter((x): x is Rect => !!x);
async function measure() {
  const w = here();
  const { headers, handles, bodies, parts, area, rail, home, switches } = refs();
  const [h, t, b, p, a, r, o, s] = await Promise.all([
    all(headers),
    all(handles),
    all(bodies),
    all(parts),
    area ? rect('area', area) : null,
    rail ? rect('rail', rail) : null,
    home ? rect('home', home) : null,
    all(switches),
  ]);
  w.run(() => seen.set({ headers: h, handles: t, bodies: b, parts: p, area: a, rail: r, home: o, switches: s }));
}
const inside = (r: Rect, p: { x: number; y: number }) => p.x >= r.x && p.x <= r.x + r.w && p.y >= r.y && p.y <= r.y + r.h;
const titleOf = (id: string) => panels().find((p) => p.id === id)?.title ?? '';
const EDGE = 24;
/** How far around the rail's logo still counts as on it, so a finger (which hides what it is over) finds it. */
const HOME_SLOP = 8;
const grown = (r: Rect, by: number): Rect => ({ ...r, x: r.x - by, y: r.y - by, w: r.w + 2 * by, h: r.h + 2 * by });
/** The window's size, for what is placed in it (the guide's card). */
export const windowSize = scoped({ width: 1440, height: 900 });

/** How far a chip that follows the pointer keeps from the window's edges. */
const CHIP_EDGE = 8;
/** A chip's one line with its padding, for keeping it off the window's foot. */
const CHIP_LINE = 40;
/** The widest a chip that follows the pointer gets; a longer title ends in … */
const CHIP_MAX = 320;
/** Where a chip that follows the point `at` goes (a drag's icon and title): `off` right of and below it, or left of it
 * in the window's right half (anchored by its right side) and above it near the foot, never wider than the room on
 * that side. So it stays whole inside the window, one line, without being measured first. */
export function nearPoint(at: { x: number; y: number }, off = 12) {
  const { width, height } = windowSize();
  const left = at.x < width / 2;
  const room = left ? width - CHIP_EDGE - (at.x + off) : at.x - off - CHIP_EDGE;
  const below = at.y + off + CHIP_LINE <= height - CHIP_EDGE;
  return {
    ...(left ? { left: at.x + off } : { right: Math.max(CHIP_EDGE, width - (at.x - off)) }),
    top: below ? at.y + off : Math.max(CHIP_EDGE, at.y - off - CHIP_LINE),
    maxWidth: Math.max(0, Math.min(CHIP_MAX, room)),
  };
}
/** Where a chip goes beside a mark from `left` to `x` (a drop's bar between tabs), centred on `y`: right of it, or left
 * of it in the window's right half, never wider than the room on that side. */
export function besideMark(x: number, left: number, y: number, gap = 8) {
  const { width, height } = windowSize();
  const right = x < width / 2;
  const room = right ? width - CHIP_EDGE - (x + gap) : left - gap - CHIP_EDGE;
  return {
    ...(right ? { left: x + gap } : { right: Math.max(CHIP_EDGE, width - (left - gap)) }),
    top: Math.max(CHIP_EDGE, Math.min(y - CHIP_LINE / 2, height - CHIP_EDGE - CHIP_LINE)),
    maxWidth: Math.max(0, Math.min(CHIP_MAX, room)),
  };
}

/** Where the dragged panel `id` lands with the pointer at `p`, drawn as the room it would take, or nowhere. */
export function dropFor(id: string, p: { x: number; y: number }): Drop | null {
  const me = titleOf(id);
  const own = placeOf(id);
  const { headers: hs, handles: ts, bodies: bs, parts: ps, area: a, rail, home, switches } = seen();
  // the logo at the rail's top, a close target while a panel is moved: let go there, the panel closes as 关闭 does
  if (home && inside(grown(home, HOME_SLOP), p)) return { ...home, label: tr('layout.drop_hide', { me }), hide: true };
  // the rail: its switch goes in between the switches the pointer is between
  if (rail && inside(rail, p) && railPanels().some((x) => x.id === id)) {
    const others = railPanels()
      .filter((x) => x.id !== id)
      .map((x) => switches.find((r) => r.id === x.id))
      .filter((r): r is Rect => !!r);
    const { index, bar } = slotAmong(
      others.map((r) => ({ x: r.y, w: r.h })),
      p.y,
      rail.y + 16,
    );
    return { ...rail, label: tr('layout.drop_move', { me }), bar: { x: rail.x + 8, y: bar - 2, w: rail.w - 16, h: 4 }, rail: index };
  }
  // a header: a tab there, between the tabs the pointer is between
  const h = hs.find((r) => inside(r, p));
  if (h) {
    const s = placeOf(h.id);
    if (s && !(s === own && s.tabs.length < 2) && canTab(id, s.tabs.find((x) => x !== id) ?? h.id)) {
      const others = s.tabs.filter((x) => x !== id);
      const rects = others.map((x) => ts.find((r) => r.id === x)).filter((r): r is Rect => !!r);
      const { index, bar: at } = slotAmong(rects, p.x, h.x + 16);
      const host = titleOf(others[0]!);
      return {
        to: { near: others[0]!, where: 'tab', index },
        ...h,
        label: s === own ? tr('layout.drop_move', { me }) : tr('layout.drop_tab', { me, host }),
        bar: { x: at - 2, y: h.y + 8, w: 4, h: h.h - 16 },
        header: h.id,
      };
    }
  }
  // where two parts of a split meet: a new column (or row) right there
  const g = gapAt(ps, p);
  if (g)
    return {
      to: { split: g.split, index: g.index },
      ...g.line,
      label: g.row ? tr('layout.drop_column', { me }) : tr('layout.drop_row', { me }),
      bar: g.line,
    };
  // the layout's edge: a column or row of its own
  if (a && inside(a, p)) {
    const e: Edge | null = p.x < a.x + EDGE ? 'left' : p.x > a.x + a.w - EDGE ? 'right' : p.y > a.y + a.h - EDGE ? 'bottom' : p.y < a.y + EDGE ? 'top' : null;
    if (e) {
      const w = Math.min(360, a.w * 0.25),
        hh = Math.min(320, a.h * 0.3);
      const r =
        e === 'left'
          ? { x: a.x, y: a.y, w, h: a.h }
          : e === 'right'
            ? { x: a.x + a.w - w, y: a.y, w, h: a.h }
            : e === 'top'
              ? { x: a.x, y: a.y, w: a.w, h: hh }
              : { x: a.x, y: a.y + a.h - hh, w: a.w, h: hh };
      return { to: { edge: e }, ...r, label: tr('layout.drop_edge', { me, edge: WINDOW(e) }) };
    }
  }
  // a place's body: the side it is nearest, or its middle as a tab
  const b = bs.find((r) => inside(r, p));
  if (!b) return null;
  const s = placeOf(b.id);
  if (!s || (s === own && s.tabs.length < 2)) return null;
  const near = s.tabs.find((x) => x !== id)!;
  const host = titleOf(near);
  const fx = (p.x - b.x) / b.w,
    fy = (p.y - b.y) / b.h;
  const d = { left: fx, right: 1 - fx, top: fy, bottom: 1 - fy };
  const e = (Object.keys(d) as Edge[]).reduce((m, k) => (d[k] < d[m] ? k : m), 'left');
  if (d[e] > 0.25 && s !== own && canTab(id, near)) return { to: { near, where: 'tab' }, ...b, label: tr('layout.drop_tab', { me, host }) };
  const half =
    e === 'left'
      ? { x: b.x, y: b.y, w: b.w / 2, h: b.h }
      : e === 'right'
        ? { x: b.x + b.w / 2, y: b.y, w: b.w / 2, h: b.h }
        : e === 'top'
          ? { x: b.x, y: b.y, w: b.w, h: b.h / 2 }
          : { x: b.x, y: b.y + b.h / 2, w: b.w, h: b.h / 2 };
  return { to: { near, where: e }, ...half, label: tr('layout.drop_beside', { me, host, side: SIDE(e) }) };
}

/** Holds a drag of `id` at `at` (a picture of the drop indicator, where a drag cannot be held). */
export async function holdDrag(id: string, at: { x: number; y: number }) {
  const w = here();
  clearHover();
  draggingPanel.set(id);
  await measure();
  w.run(() => follow(at));
}
/** The meeting line of two parts of a split under the pointer (a few points either side of the gap count). */
function gapAt(ps: Rect[], p: { x: number; y: number }) {
  const SLOP = 6;
  const bySplit = new Map<string, { i: number; r: Rect }[]>();
  for (const r of ps) {
    const k = r.id.lastIndexOf(':');
    const split = r.id.slice(0, k);
    bySplit.set(split, [...(bySplit.get(split) ?? []), { i: Number(r.id.slice(k + 1)), r }]);
  }
  for (const [split, list] of bySplit) {
    list.sort((x, y) => x.i - y.i);
    for (let k = 0; k + 1 < list.length; k++) {
      const a = list[k]!.r,
        b = list[k + 1]!.r;
      const row = b.x >= a.x + a.w - 1;
      const line = row
        ? { x: a.x + a.w - SLOP, y: Math.max(a.y, b.y), w: b.x - (a.x + a.w) + 2 * SLOP, h: Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y) }
        : { x: Math.max(a.x, b.x), y: a.y + a.h - SLOP, w: Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x), h: b.y - (a.y + a.h) + 2 * SLOP };
      if (p.x >= line.x && p.x <= line.x + line.w && p.y >= line.y && p.y <= line.y + line.h) {
        const mid = row ? { x: line.x + line.w / 2 - 2, y: line.y, w: 4, h: line.h } : { x: line.x, y: line.y + line.h / 2 - 2, w: line.w, h: 4 };
        return { split, index: list[k + 1]!.i, row, line: mid };
      }
    }
  }
  return null;
}
export function follow(at: { x: number; y: number }) {
  dragAt.set(at);
  const id = draggingPanel();
  dropAt.set(id ? dropFor(id, at) : null);
}
function drop(id: string, at: { x: number; y: number }, cancelled: boolean) {
  const d = cancelled ? null : dropFor(id, at);
  draggingPanel.set(null);
  dropAt.set(null);
  dragAt.set(null);
  if (d?.hide) hide(id);
  else if (d?.rail !== undefined) moveOnRail(id, d.rail);
  else if (d?.to) place(id, d.to);
}

export function PanelBody(props: { children?: JSX.Element; testID?: string }) {
  return (
    <View class="flex-1" testID={props.testID}>
      {props.children}
    </View>
  );
}
