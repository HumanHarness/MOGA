// A right-click menu, one list of items for every platform: the desktop's own menu (Menu.popup at the pointer), and on
// the web, where that does nothing, and on touch screens (a finger held: an iPad, a phone), the same items drawn by the
// app around what was pressed, with the same separators, submenus and shortcuts. A view gets one with `RightMenu` (around it) or `menuOn` (its onContextMenu, the
// desktop's only: pair it with RightMenu on the web).
import type { Held } from './held';
import { keymap, platform, signal, Text, View, type JSX, type Signal, type ViewStyle } from 'nsh';
import { ContextMenu, MenuItem as MenuRow, MenuSeparator, Submenu } from 'nsh/base';
import { Menu, type MenuItem } from 'nsh/desktop';
import { Icon } from './icon';
import { ICONS, type IconName } from './icons';
import { labelDot } from './label-dots';
import { LOOK, type Label } from './labels';

/** One item: a separator, a submenu, or something to do. Every item has an icon, drawn in a column of its own before
 * the label, so labels line up in every menu and submenu; a checkable item shows a check in place of its icon while it
 * is checked. A colour label has its own dot there (`{ dot: 'blue' }`), which keeps its colour with the check in it. `testID` names its drawn row on the web (the desktop's menu is the system's, which tests cannot press).
 * `shortcut` is the key that does the same, as `nsh/keymap` writes it, shown at the row's end. */
export type MenuEntry =
  | { type: 'separator' }
  | {
      label: string;
      icon: IconName | { dot: Label };
      onSelect?: () => void;
      disabled?: boolean;
      /** Checkable: the check takes the icon's place while true. */
      checked?: boolean;
      /** What the same thing is on the keyboard, shown at the row's end (it does not bind the key: the app has). */
      shortcut?: string;
      /** It deletes or takes something back: it asks first, is last in its menu after a separator, and its icon and
       * label are in the error colour. */
      destructive?: boolean;
      submenu?: MenuEntries;
      testID?: string;
    };
/** A menu's items; `false`, `null` and `undefined` are left out (`cond && { … }`), and so are separators at either end or
 * next to each other, so a menu builds its groups with conditions and never shows an empty one. */
export type MenuEntries = readonly (MenuEntry | false | null | undefined | '' | 0)[];

const WEB = platform.os === 'web';
/** Where the app draws a RightMenu's items (nsh/base's ContextMenu): the web, which has no menu of its own, and touch
 * screens, where a finger held on what it is about opens it (a popup by the finger on an iPad); the desktops show
 * their own menu at the pointer. */
const DRAWN = WEB || platform.os === 'ios' || platform.os === 'android';

/** A right-click menu is open: tooltips keep away meanwhile (Hint), or they cover it. */
export const menuShowing = signal(false);

/** The items that show: the left-out ones gone, and no separator first, last or after another. */
export function tidy(items: MenuEntries): MenuEntry[] {
  const out: MenuEntry[] = [];
  for (const m of items) {
    if (!m) continue;
    if ('type' in m) {
      if (out.length && !('type' in out[out.length - 1]!)) out.push(m);
      continue;
    }
    out.push(m);
  }
  while (out.length && 'type' in out[out.length - 1]!) out.pop();
  return out;
}

/** The desktop's items: a shortcut shown (the app binds its keys itself, so the menu must not take them). */
function native(items: MenuEntries): MenuItem[] {
  return tidy(items).map((m) =>
    'type' in m
      ? m
      : {
          label: m.label,
          // an SVG is a template there: drawn in the menu's text colour, so a label's dot is a bitmap
          icon: typeof m.icon === 'object' ? labelDot(m.icon.dot, m.checked) : ICONS[m.checked ? 'check' : m.icon],
          disabled: m.disabled,
          onSelect: m.onSelect,
          destructive: m.destructive,
          ...(m.submenu ? { submenu: native(m.submenu) } : {}),
          ...(m.shortcut ? { shortcut: m.shortcut, when: 'notEditing' as const } : {}),
        },
  );
}

/** Opens `items` at `at` (the window's points) on the desktop; resolves when the menu closes. */
export const popup = (items: MenuEntries, at?: { x: number; y: number }) => Promise.resolve(Menu.popup(native(items), at));

/** What a view's onContextMenu takes: the desktop's menu at the pointer (nothing on the web, where RightMenu draws it). */
export const menuOn = (items: () => MenuEntries) =>
  DRAWN ? undefined : (e: { pagePosition: { x: number; y: number } }) => void popup(items(), e.pagePosition);
/** The old name of `menuOn`. */
export const popMenu = menuOn;

/** A shortcut as this keyboard shows it (⌘K on a Mac, Ctrl+K elsewhere). */
function keyLabel(s: string): string {
  try {
    return keymap.label(s);
  } catch {
    return s;
  }
}

const POPUP = 'min-w-48 rounded-(--radius) bg-surface-container-highest p-(--space-2) shadow-lg';
const ROW =
  'h-10 flex-row items-center gap-(--space-3) rounded-(--radius-sm) pl-(--space-3) pr-(--space-4) hover:bg-accent focus:bg-accent disabled:opacity-40';
const WORD = 'flex-1 text-(length:--type-body-medium) leading-(--type-body-medium-line)';
const KEY = 'pl-(--space-4) text-(length:--type-label-medium) leading-(--type-label-medium-line) text-muted-foreground';

/** The leading column: every row's icon (or its check) in the same width, so the labels start at one edge. */
function Lead(props: { m: Extract<MenuEntry, { label: string }> }) {
  const { icon, checked, destructive } = props.m;
  return (
    <View class="w-5 items-center">
      {typeof icon === 'object' ? (
        <View class={`h-3.5 w-3.5 items-center justify-center rounded-(--radius-full) ${LOOK[icon.dot].solid}`}>
          {checked ? <Icon name="check" size={10} tone="background" /> : null}
        </View>
      ) : (
        <Icon name={checked ? 'check' : icon} size={18} tone={destructive ? 'destructive' : 'muted-foreground'} />
      )}
    </View>
  );
}

/** The web's rows of `items`, nested as the desktop's are. */
function Rows(props: { items: MenuEntries }) {
  return (
    <>
      {tidy(props.items).map((m) =>
        'type' in m ? (
          <MenuSeparator class="h-(--space-2)" />
        ) : m.submenu ? (
          // the trigger is a plain row: the Submenu makes a menu item of it. A MenuItem inside took the pointer for itself,
          // so the submenu never opened, and a press chose it and closed the menu
          <Submenu
            disabled={m.disabled}
            trigger={
              <View class={`${ROW} ${m.disabled ? 'opacity-40' : ''}`} testID={m.testID}>
                <Lead m={m} />
                <Text class={`${WORD} text-foreground`}>{m.label}</Text>
                <Icon name="chevron-right" size={16} tone="muted-foreground" />
              </View>
            }
          >
            <Rows items={m.submenu} />
          </Submenu>
        ) : (
          <MenuRow disabled={m.disabled} onSelect={m.onSelect} class={ROW} testID={m.testID}>
            <Lead m={m} />
            <Text class={`${WORD} ${m.destructive ? 'text-destructive' : 'text-foreground'}`}>{m.label}</Text>
            {m.shortcut ? <Text class={KEY}>{keyLabel(m.shortcut)}</Text> : null}
          </MenuRow>
        ),
      )}
    </>
  );
}

/** A button inside a RightMenu takes a finger held on it before the menu does (the innermost view that hears presses
 * gets the long press too): its `onLongPress={opener.hold}` opens the menu around it, given the same opener. */
export type MenuOpener = { open: Signal<boolean>; pop?: () => void; hold: () => void };
export function menuOpener(): MenuOpener {
  const o: MenuOpener = { open: signal(false), hold: () => (o.pop ? o.pop() : o.open.set(true)) };
  return o;
}

/** Wraps what is right-clicked: its menu, the system's on the desktop and drawn by the app on the web. `onOpenChange`
 * hears it open and close (a tooltip keeps away meanwhile). An empty menu opens nothing. */
export function RightMenu(props: {
  items: () => MenuEntries;
  /** The wrapped item handles Ctrl-click as a selection gesture. */
  onControlClick?: (keys: Held) => void;
  children: JSX.Element;
  class?: string;
  /** Where it sits, for one placed by hand (a tick on the play bar). */
  style?: ViewStyle;
  onOpenChange?: (open: boolean) => void;
  /** Opens it from a long press of a button inside it (menuOpener). */
  opener?: MenuOpener;
  testID?: string;
}) {
  if (!DRAWN) {
    const show = (at?: { x: number; y: number }) => {
      // told first, so a menu about what is under the pointer can pick it before its items are read
      props.onOpenChange?.(true);
      const items = props.items();
      if (!tidy(items).length) return props.onOpenChange?.(false);
      menuShowing.set(true);
      void popup(items, at).finally(() => {
        menuShowing.set(false);
        props.onOpenChange?.(false);
      });
    };
    if (props.opener) props.opener.pop = () => show();
    return (
      <View
        class={props.class ?? 'min-w-0'}
        style={props.style}
        onContextMenu={(e) => {
          // AppKit delivers Control + primary click as a context menu instead of a press.
          if (platform.os === 'macos' && props.onControlClick && e.pointerType === 'mouse' && e.modifiers.control) return props.onControlClick(e.modifiers);
          show(e.pagePosition);
        }}
        testID={props.testID}
      >
        {props.children}
      </View>
    );
  }
  const control = WEB && props.onControlClick ? signal(false) : undefined;
  // its rows are made when it opens: read at once, every box on the node graph would work out its wire menu on each draw
  const open = signal(false);
  return (
    <ContextMenu
      disabled={control?.()}
      onMouseLeave={control ? () => control.set(false) : undefined}
      onMouseMove={control ? (e) => control.set(e.modifiers.control) : undefined}
      class={props.class ?? 'min-w-0'}
      style={props.style}
      popupClass={POPUP}
      trigger={props.children}
      open={props.opener ? props.opener.open() : undefined}
      onOpenChange={(e) => {
        props.opener?.open.set(e.open);
        open.set(e.open);
        menuShowing.set(e.open);
        props.onOpenChange?.(e.open);
      }}
      testID={props.testID}
    >
      {open() || props.opener?.open() ? <Rows items={props.items()} /> : null}
    </ContextMenu>
  );
}
