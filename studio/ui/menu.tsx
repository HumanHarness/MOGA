// A right-click menu: the desktop's own (Menu.popup at the pointer), and on the web, where that does nothing, the same
// items drawn by the app around what was right-clicked.
import { platform, Text, type JSX } from 'nsh';
import { ContextMenu, MenuItem as MenuRow } from 'nsh/base';
import { Menu } from 'nsh/desktop';

export type MenuEntry = { label: string; disabled?: boolean; onSelect: () => void };

/** What a view's onContextMenu takes: the desktop's menu at the pointer (nothing on the web, where RightMenu draws it). */
export const popMenu = (items: () => MenuEntry[]) =>
  platform.os === 'web' ? undefined : (e: { pagePosition: { x: number; y: number } }) => void Menu.popup(items(), e.pagePosition);

/** Wraps what is right-clicked: on the web, its menu drawn by the app; elsewhere the child as it is. */
export function RightMenu(props: { items: () => MenuEntry[]; children: JSX.Element; class?: string }) {
  if (platform.os !== 'web') return props.children;
  return (
    <ContextMenu
      class={props.class ?? 'min-w-0'}
      popupClass="min-w-48 rounded-(--radius) bg-surface-container-highest p-(--space-2) shadow-lg"
      trigger={props.children}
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
