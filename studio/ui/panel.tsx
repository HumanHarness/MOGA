// A panel: a rounded tonal block on the window's background, a header of one fixed height (an icon and a label that
// say what it is for, then its tabs or actions) and a body that takes the rest. Every panel in the window is one of
// these, so gaps, header heights and colors stay the same everywhere and follow the theme.
import { inContent, uiZoom } from './zoom';
import { createMotion, effect, platform, reduceMotion, signal, Text, untracked, View, type JSX, type ViewRef } from 'nsh';
import { ARROW, dragCursor } from './cursors';
import { ContextMenu, MenuItem as DrawnItem, Button as Press, Tooltip } from 'nsh/base';
import { Menu, type MenuItem } from 'nsh/desktop';
import { IconButton } from './button';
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
  shownPlaces,
  type Drop,
  type Edge,
} from '../panels';
import { Icon, type IconName } from './icon';
import { bind, here, perScope, scoped } from '../scope';
import { InPanel, spot } from './spot';
import { t as tr } from 'nsh/i18n';

/** A panel's block. `id` (else the panel it is drawn in) lets it flash when its rail switch is pressed while it shows. */
export function Panel(props: { children?: JSX.Element; testID?: string; id?: string }) {
  const id = props.id ?? InPanel();
  return (
    <View class="flex-1 overflow-hidden rounded-(--radius-lg) bg-surface-container-low" testID={props.testID}>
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

/** The fixed-height top of a panel: icon + label, then whatever follows (tabs, actions), and a close button when the
 * panel can be closed. `inset` drops the side padding, for tabs that fill the width. Panels sharing one place show
 * each one's handle as a tab, in the order a person put them: the one showing has its name, the others their icon. */
export function PanelHeader(props: {
  children?: JSX.Element;
  icon?: IconName;
  title?: string;
  onClose?: () => void;
  inset?: boolean;
  /** The panel's id: its icon and title become the handle that moves it (drag) and closes it (right-click menu). */
  handle?: string;
  /** Panels sharing this place, in their order, each a handle; `front` is the one showing. */
  stack?: { id: string; icon: IconName; title: string }[];
  front?: string;
}) {
  const label = (
    <>
      {props.icon ? <Icon name={props.icon} size={18} tone="muted-foreground" /> : null}
      {props.title ? <Text class="text-(length:--type-title-small) leading-(--type-title-small-line) font-semibold text-foreground">{props.title}</Text> : null}
    </>
  );
  const key = props.stack?.[0]?.id ?? props.handle;
  let tabRow: ViewRef | undefined;
  const lit = () => !!key && dropAt()?.header === key;
  return (
    <View
      ref={bind((r: ViewRef) => key && refs().headers.set(key, r))}
      class={`h-(--panel-header) shrink-0 flex-row items-center gap-(--space-3) ${props.inset ? '' : 'px-(--space-5)'} ${lit() ? 'bg-primary/25' : ''}`}
      testID={key ? `header-${key}` : undefined}
    >
      {props.stack && props.stack.length > 1 ? (
        <View ref={(r: ViewRef) => (tabRow = r)} class="flex-row items-center gap-(--space-1)" testID={`tabs-${key}`}>
          {props.stack.map((t) => (
            <Handle
              id={t.id}
              icon={t.icon}
              title={t.title}
              front={t.id === props.front}
              compact={t.id !== props.front}
              tab
              onPress={() => {
                // the tab showing stays: closing is the right-click menu's, so a quick second press does not take it away
                if (t.id === props.front) return;
                // like an M3E navigation bar: the chosen tab's pill opens out to its name on a spring, the other folds
                // to its icon; only this row moves, and the panel's content switches at once
                if (!reduceMotion()) tabRow?.animateLayout({ type: 'spring', ...SPRING.spatialFast });
                open(t.id);
              }}
            />
          ))}
        </View>
      ) : props.handle ? (
        <Handle id={props.handle} icon={props.icon} title={props.title} front />
      ) : (
        label
      )}
      {props.children}
      {props.onClose ? <IconButton icon="x" label={tr('layout.close_panel', { name: props.title ?? '' }).trim()} size="sm" onPress={props.onClose} /> : null}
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
        onContextMenu={WEB ? undefined : (e) => void Menu.popup(placeMenu(props.id), e.pagePosition)}
        class={`h-8 flex-row items-center overflow-hidden ${
          props.tab
            ? `gap-(--space-2) rounded-(--radius-full) px-(--space-3) ${props.front ? 'bg-secondary-container' : 'hover:bg-accent'}`
            : 'gap-(--space-3) rounded-(--radius-sm) px-(--space-2) hover:bg-accent'
        } ${draggingPanel() === props.id ? 'bg-secondary-container' : ''}`}
        accessibilityLabel={tr('common.label_hint', { label: props.title ?? '', hint: hint() })}
        tooltip={
          <Tooltip class="rounded-(--radius-sm) bg-inverse-surface px-(--space-3) py-(--space-2)" delay={600}>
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
        {props.title && !props.compact ? props.tab ? <Enter from="fade">{name()}</Enter> : name() : null}
      </Press>
    </DragSource>
  );
  // the browser has no menus of the system's: a drawn one, that plays the guide and closes the panel (moving it is the
  // drag's there)
  return WEB ? <DrawnMenu id={props.id} title={props.title} trigger={handle} /> : handle;
}

/** The right-click menu the browser draws (it has no menus of the system's) around a panel's handle or rail switch:
 * the panel's guide, then closing it; on a rail switch (`rail`), opening it while it does not show (`shown`), as
 * `onOpen` does. Moving it and windows of its own are the drag's and the desktop's. */
export function DrawnMenu(props: { id: string; title?: string; trigger: JSX.Element; rail?: boolean; shown?: () => boolean; onOpen?: () => void }) {
  const pre = props.rail ? 'rail-' : '';
  const row = 'h-10 flex-row items-center gap-(--space-3) rounded-(--radius-sm) px-(--space-3) hover:bg-accent';
  const word = 'text-(length:--type-label-large) leading-(--type-label-large-line) text-foreground';
  return (
    <ContextMenu trigger={props.trigger} popupClass="min-w-40 rounded-(--radius) bg-surface-container-highest p-(--space-2) shadow-lg">
      {panelGuide.has(props.id) ? (
        <DrawnItem onSelect={() => panelGuide.start(props.id)} class={row} testID={`${pre}panel-guide-${props.id}`}>
          <Icon name="info" size={18} tone="foreground" />
          <Text class={word}>{tr('guide.panel.open', { name: props.title ?? '' })}</Text>
        </DrawnItem>
      ) : null}
      {props.shown && !props.shown() ? (
        <DrawnItem onSelect={() => (props.onOpen ?? (() => open(props.id)))()} class={row} testID={`${pre}open-${props.id}`}>
          <Icon name="eye" size={18} tone="foreground" />
          <Text class={word}>{tr('layout.open')}</Text>
        </DrawnItem>
      ) : (
        <DrawnItem onSelect={() => hide(props.id)} class={row} testID={`${pre}close-${props.id}`}>
          <Icon name="x" size={18} tone="foreground" />
          <Text class={word}>{tr('layout.hide')}</Text>
        </DrawnItem>
      )}
      {props.rail
        ? railMoves(props.id).map((m) => (
            <DrawnItem onSelect={m.run} class={row} testID={`rail-move-${m.key}-${props.id}`}>
              <Icon name={m.key === 'up' ? 'arrow-up' : 'arrow-down'} size={18} tone="foreground" />
              <Text class={word}>{m.label}</Text>
            </DrawnItem>
          ))
        : null}
    </ContextMenu>
  );
}

const WEB = platform.os === 'web';

/** On a touch screen a drag waits for a sideways move and fails on an up-or-down one; a mouse drags any way. */
const DRAG_SIDEWAYS = platform.desktop ? undefined : { activeOffsetX: 10, failOffsetY: 10 };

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
/** What drags something by a handle: a panel (its header, a tab, its rail switch) or a preview tab along its strip. A
 * move past a few points claims the pointer from the press inside, so a click stays a click. */
export function DragHandle(props: { drag: DragMoves; movable?: () => boolean; class?: string; children?: JSX.Element }) {
  const held = signal(false);
  return (
    <View
      class={props.class}
      // it can be picked up and moved: the hand, closed while it is
      style={{ cursor: (props.movable?.() ?? true) ? dragCursor(held()) : ARROW }}
      // a finger starts a drag only by moving sideways, so a swipe up or down on the rail (or a header) scrolls it
      panActivation={DRAG_SIDEWAYS}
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
/** The panel's guide, first in its right-click menu, when it has one. */
function guideItems(id: string): MenuItem[] {
  return panelGuide.has(id)
    ? ([{ label: tr('guide.panel.open', { name: titleOf(id) }), onSelect: () => panelGuide.start(id) }, { type: 'separator' }] as MenuItem[])
    : [];
}

/** What a right click offers: the panel's guide, then its moves: into another place as a tab, beside a place, to the
 * window's edge, into a window of its own, or away. A popped-out panel's: back into the main window, or away. */
export function placeMenu(id: string): MenuItem[] {
  if (isFloating(id)) return [...guideItems(id), dockItem(id), { type: 'separator' }, closeItem(id)] as MenuItem[];
  return [...guideItems(id), closeItem(id), ...popItems(id), { type: 'separator' }, ...moveItems(id)] as MenuItem[];
}

/** What a rail switch's right click offers: the panel's guide, then opening it (closing it while it shows), a window of
 * its own (or back from one), and the header's moves. `shown` and `onOpen` let the rail say what showing is (from
 * Settings no panel shows, and opening one leaves Settings). */
export function railMenu(id: string, shown: () => boolean = () => isOpen(id), onOpen: () => void = () => open(id)): MenuItem[] {
  const toggle = shown() ? closeItem(id) : { label: tr('layout.open'), onSelect: onOpen };
  const along = railMoves(id).map((m) => ({ label: m.label, onSelect: m.run }));
  const order = along.length ? [{ type: 'separator' }, ...along] : [];
  if (isFloating(id)) return [...guideItems(id), toggle, dockItem(id), ...order] as MenuItem[];
  return [...guideItems(id), toggle, ...popItems(id), ...order, { type: 'separator' }, ...moveItems(id)] as MenuItem[];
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

const closeItem = (id: string): MenuItem => ({ label: tr('layout.hide'), onSelect: () => hide(id) });
const dockItem = (id: string): MenuItem => ({ label: tr('layout.dock_back'), onSelect: () => dockBack(id) });
const popItems = (id: string): MenuItem[] => (canPopOut(id) ? [{ label: tr('layout.pop_out'), onSelect: () => popOut(id) }] : []);
/** Into another place as a tab, beside a place, to the window's edge. */
function moveItems(id: string): MenuItem[] {
  const others = shownPlaces().filter((p) => !p.place.tabs.includes(id) || p.place.tabs.length > 1);
  const near = (p: (typeof others)[number]) => p.place.tabs.find((x) => x !== id)!;
  const none = [{ label: tr('layout.no_other_panels'), disabled: true }];
  const tabs = others.filter((p) => !p.place.tabs.includes(id) && canTab(id, near(p)));
  return [
    {
      label: tr('layout.menu_tab'),
      submenu: tabs.length ? tabs.map((p) => ({ label: p.title, onSelect: () => place(id, { near: near(p), where: 'tab' }) })) : none,
    },
    ...(['left', 'right', 'top', 'bottom'] as Edge[]).map((e) => ({
      label: tr('layout.menu_beside', { side: SIDE(e) }),
      submenu: others.length ? others.map((p) => ({ label: p.title, onSelect: () => place(id, { near: near(p), where: e }) })) : none,
    })),
    { type: 'separator' },
    ...(['left', 'right', 'bottom'] as Edge[]).map((e) => ({ label: tr('layout.menu_edge', { edge: WINDOW(e) }), onSelect: () => place(id, { edge: e }) })),
  ] as MenuItem[];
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
  switches: new Map<string, ViewRef>(),
}));
type Seen = { headers: Rect[]; handles: Rect[]; bodies: Rect[]; parts: Rect[]; area: Rect | null; rail: Rect | null; switches: Rect[] };
const seen = scoped<Seen>({ headers: [], handles: [], bodies: [], parts: [], area: null, rail: null, switches: [] });
async function rect(id: string, r: ViewRef): Promise<Rect | null> {
  const m = await r.measure().catch(() => null);
  return m && m.bounds.size.width > 0 ? { id, x: m.pagePosition.x, y: m.pagePosition.y, w: m.bounds.size.width, h: m.bounds.size.height } : null;
}
const all = async (of: Map<string, ViewRef>) => (await Promise.all([...of].map(([id, r]) => rect(id, r)))).filter((x): x is Rect => !!x);
async function measure() {
  const w = here();
  const { headers, handles, bodies, parts, area, rail, switches } = refs();
  const [h, t, b, p, a, r, s] = await Promise.all([
    all(headers),
    all(handles),
    all(bodies),
    all(parts),
    area ? rect('area', area) : null,
    rail ? rect('rail', rail) : null,
    all(switches),
  ]);
  w.run(() => seen.set({ headers: h, handles: t, bodies: b, parts: p, area: a, rail: r, switches: s }));
}
const inside = (r: Rect, p: { x: number; y: number }) => p.x >= r.x && p.x <= r.x + r.w && p.y >= r.y && p.y <= r.y + r.h;
const titleOf = (id: string) => panels().find((p) => p.id === id)?.title ?? '';
const EDGE = 24;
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
  const { headers: hs, handles: ts, bodies: bs, parts: ps, area: a, rail, switches } = seen();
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
  if (d?.rail !== undefined) moveOnRail(id, d.rail);
  else if (d?.to) place(id, d.to);
}

export function PanelBody(props: { children?: JSX.Element; testID?: string }) {
  return (
    <View class="flex-1" testID={props.testID}>
      {props.children}
    </View>
  );
}
