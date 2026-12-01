// A panel: a rounded tonal block on the window's background, a header of one fixed height (an icon and a label that
// say what it is for, then its tabs or actions) and a body that takes the rest. Every panel in the window is one of
// these, so gaps, header heights and colors stay the same everywhere and follow the theme.
import { signal, Text, View, type JSX, type ViewRef } from 'nsh';
import { Button as Press, Tooltip } from 'nsh/base';
import { Menu, type MenuItem } from 'nsh/desktop';
import { IconButton } from './button';
import {
  bringToFront,
  canTab,
  dockOf,
  panels,
  shownPlaces,
  dragAt,
  draggingPanel,
  dropDock,
  dropOnto,
  hide,
  hostOf,
  joinTab,
  moveTo,
  dropSplit,
  splitWith,
  type Dock,
} from '../panels';
import { Icon, type IconName } from './icon';

export function Panel(props: { children?: JSX.Element; testID?: string }) {
  return (
    <View class="flex-1 overflow-hidden rounded-(--radius-lg) bg-surface-container-low" testID={props.testID}>
      {props.children}
    </View>
  );
}

/** The fixed-height top of a panel: icon + label, then whatever follows (tabs, actions), and a close button when the
 * panel can be closed. What can outgrow it (a row of tabs) scrolls sideways inside it; `inset` drops the side padding,
 * for tabs that fill the width. Panels sharing one place show each one's handle, as tabs. */
export function PanelHeader(props: {
  children?: JSX.Element;
  icon?: IconName;
  title?: string;
  onClose?: () => void;
  inset?: boolean;
  /** The panel's id: its icon and title become the handle that moves it (drag) and hides it (press). */
  handle?: string;
  /** false: the handle only hides the panel (the preview, which stays in the middle). */
  movable?: boolean;
  /** Panels sharing this place (the host first), each a handle; `front` is the one showing. */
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
  return (
    <View
      ref={(r: ViewRef) => key && props.movable !== false && headers.set(key, r)}
      class={`h-(--panel-header) shrink-0 flex-row items-center gap-(--space-3) ${props.inset ? '' : 'px-(--space-5)'} ${key && dropOnto() === key ? 'bg-primary/25' : ''}`}
      testID={key ? `header-${key}` : undefined}
    >
      {props.stack && props.stack.length > 1 ? (
        // the other tabs as icons on the left, the one showing last, with its name, next to what it shows
        [...props.stack.filter((t) => t.id !== props.front), ...props.stack.filter((t) => t.id === props.front)].map((t) => (
          <Handle
            id={t.id}
            icon={t.icon}
            title={t.title}
            front={t.id === props.front}
            compact={t.id !== props.front}
            onPress={() => (t.id === props.front ? hide(t.id) : bringToFront(t.id))}
          />
        ))
      ) : props.handle ? (
        <Handle id={props.handle} icon={props.icon} title={props.title} movable={props.movable} front onPress={() => hide(props.handle!)} />
      ) : (
        label
      )}
      <If when={key && dropOnto() === key}>
        <Text class="text-(length:--type-label-large) leading-(--type-label-large-line) font-medium text-primary" testID="drop-tab">
          松开，放进这里当一个标签
        </Text>
      </If>
      {props.children}
      {props.onClose ? <IconButton icon="x" label={`关闭 ${props.title ?? ''}`.trim()} size="sm" onPress={props.onClose} /> : null}
    </View>
  );
}

/** A panel's icon and title: dragged, it moves the panel (to a side, or onto another's header); pressed, `onPress`;
 * right-clicked, a menu of the same moves. `compact`: the icon alone (a tab not in front). */
function Handle(props: { id: string; icon?: IconName; title?: string; movable?: boolean; front?: boolean; compact?: boolean; onPress: () => void }) {
  const hint = () => (props.movable === false ? '点一下收起' : props.front ? '拖动换位置，点一下收起' : '点一下切到这里，拖动换位置');
  return (
    <DragSource id={props.id} movable={props.movable}>
      <Press
        onPress={props.onPress}
        onContextMenu={(e) => props.movable !== false && void Menu.popup(placeMenu(props.id), e.pagePosition)}
        class={`-mx-(--space-2) h-8 flex-row items-center gap-(--space-3) rounded-(--radius-sm) px-(--space-2) hover:bg-accent ${draggingPanel() === props.id ? 'bg-secondary-container' : ''}`}
        accessibilityLabel={`${props.title ?? ''}：${hint()}`}
        tooltip={
          <Tooltip class="rounded-(--radius-sm) bg-inverse-surface px-(--space-3) py-(--space-2)" delay={600}>
            <Text class="text-(length:--type-body-small) leading-(--type-body-small-line) text-inverse-on-surface">
              {props.compact ? `${props.title ?? ''}：${hint()}` : hint()}
            </Text>
          </Tooltip>
        }
        testID={`handle-${props.id}`}
      >
        {props.icon ? <Icon name={props.icon} size={18} tone={props.front ? 'foreground' : 'muted-foreground'} /> : null}
        {props.title && !props.compact ? (
          <Text
            class={`text-(length:--type-title-small) leading-(--type-title-small-line) font-semibold ${props.front ? 'text-foreground' : 'text-muted-foreground'}`}
          >
            {props.title}
          </Text>
        ) : null}
      </Press>
    </DragSource>
  );
}

/** What moves a panel when dragged: its header's handle, or its switch on the rail. A move past a few points claims
 * the pointer from the press inside; from then on it is a drag, dropped on a side or on another panel's header. */
export function DragSource(props: { id: string; movable?: boolean; children?: JSX.Element }) {
  return (
    <View
      onMoveShouldSetResponderCapture={(_, g) => props.movable !== false && Math.hypot(g.dx, g.dy) > 4}
      onResponderGrant={(e) => {
        draggingPanel.set(props.id);
        void measureHeaders();
        follow({ x: e.pageX, y: e.pageY });
      }}
      onResponderMove={(e) => follow({ x: e.pageX, y: e.pageY })}
      onResponderRelease={(e) => dropPanel(props.id, { x: e.pageX, y: e.pageY }, false)}
      onResponderTerminate={(e) => dropPanel(props.id, { x: e.pageX, y: e.pageY }, true)}
    >
      {props.children}
    </View>
  );
}

const SIDE: Record<Dock, string> = { left: '移到左边', right: '移到右边', bottom: '移到预览下方' };
/** The moves a right click offers: into another panel's place as a tab, a place of its own, a side, or away. */
export function placeMenu(id: string): MenuItem[] {
  const others = shownPlaces().filter((p) => canTab(id, p.id));
  return [
    {
      label: '放进这个面板当标签',
      submenu: others.length ? others.map((p) => ({ label: p.title, onSelect: () => joinTab(id, p.id) })) : [{ label: '没有别的面板开着', disabled: true }],
    },
    {
      label: '叠在这个面板上方',
      submenu: others.length
        ? others.map((p) => ({ label: p.title, onSelect: () => splitWith(id, p.id, 'above') }))
        : [{ label: '没有别的面板开着', disabled: true }],
    },
    {
      label: '叠在这个面板下方',
      submenu: others.length
        ? others.map((p) => ({ label: p.title, onSelect: () => splitWith(id, p.id, 'below') }))
        : [{ label: '没有别的面板开着', disabled: true }],
    },
    hostOf(id) !== id ? { label: '单独占一个位置', onSelect: () => moveTo(id, dockOf(panels().find((p) => p.id === hostOf(id))!)) } : null,
    { type: 'separator' },
    ...(['left', 'right', 'bottom'] as Dock[]).map((d) => ({ label: SIDE[d], onSelect: () => moveTo(id, d) })),
    { type: 'separator' },
    { label: '收起', onSelect: () => hide(id) },
  ].filter(Boolean) as MenuItem[];
}

// every movable panel's header and every place's body, measured when a drag starts, so a drop over a header (tabs)
// or over a body's top or bottom half (stacked) can be told from a drop on a side
type Rect = { id: string; x: number; y: number; w: number; h: number };
const headers = new Map<string, ViewRef>();
const headerRects = signal<Rect[]>([]);
/** Where a place is drawn, for a drop on its body: its id (the place's host) → its view. */
export const bodies = new Map<string, ViewRef>();
const bodyRects = signal<Rect[]>([]);
async function rects(of: Map<string, ViewRef>) {
  const out: Rect[] = [];
  for (const [id, r] of of) {
    const m = await r.measure().catch(() => null);
    if (m && m.bounds.size.width > 0) out.push({ id, x: m.pagePosition.x, y: m.pagePosition.y, w: m.bounds.size.width, h: m.bounds.size.height });
  }
  return out;
}
async function measureHeaders() {
  headerRects.set(await rects(headers));
  bodyRects.set(await rects(bodies));
}
const inside = (r: Rect, p: { x: number; y: number }) => p.x >= r.x && p.x <= r.x + r.w && p.y >= r.y && p.y <= r.y + r.h;
/** The place whose body is under the pointer, and the half: the dragged panel would be stacked there. */
function bodyAt(id: string, p: { x: number; y: number }) {
  const hit = bodyRects().find((r) => inside(r, p));
  if (!hit || hit.id === id || hostOf(hit.id) === hostOf(id)) return null;
  const side: 'above' | 'below' = p.y < hit.y + hit.h / 2 ? 'above' : 'below';
  return { ...hit, side, h: hit.h / 2, y: side === 'above' ? hit.y : hit.y + hit.h / 2 };
}
function headerAt(id: string, p: { x: number; y: number }) {
  const own = hostOf(id);
  const hit = headerRects().find((r) => inside(r, p));
  // its own place, or a panel that is a tab of it, is no place to go
  return hit && hit.id !== own && canTab(id, hit.id) ? hit.id : null;
}

/** Where a dragged panel lands: the dock under the pointer (its edge columns, or under the preview). */
export const windowSize = signal({ width: 1440, height: 900 });
export function dockAt(p: { x: number; y: number }): Dock | null {
  const { width, height } = windowSize();
  if (p.x < width * 0.3) return 'left';
  if (p.x > width * 0.75) return 'right';
  if (p.y > height * 0.55) return 'bottom';
  return null;
}
function follow(at: { x: number; y: number }) {
  dragAt.set(at);
  const id = draggingPanel();
  const onto = id ? headerAt(id, at) : null;
  const half = id && !onto ? bodyAt(id, at) : null;
  dropOnto.set(onto);
  dropSplit.set(half);
  dropDock.set(onto || half ? null : dockAt(at));
}
function dropPanel(id: string, at: { x: number; y: number }, cancelled: boolean) {
  const onto = cancelled ? null : headerAt(id, at);
  const half = cancelled || onto ? null : bodyAt(id, at);
  draggingPanel.set(null);
  dropDock.set(null);
  dropOnto.set(null);
  dropSplit.set(null);
  dragAt.set(null);
  if (onto) return joinTab(id, onto);
  if (half) return splitWith(id, half.id, half.side);
  const d = cancelled ? null : dockAt(at);
  if (d) moveTo(id, d);
}

export function PanelBody(props: { children?: JSX.Element; testID?: string }) {
  return (
    <View class="flex-1" testID={props.testID}>
      {props.children}
    </View>
  );
}
