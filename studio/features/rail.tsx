// The Control Rail: one full-height column at the window's left edge. Its switches show and hide the panels (pressing
// the one already shown hides it, so the preview gets the room), and dragged out they put one where it is dropped: a
// side, or another panel's header as a tab. Settings sit at the bottom; on the web the desktop app's download above them.
// When the switches are taller than the window (an iPad held sideways, a short window), the rail scrolls; on a touch
// screen a swipe up or down scrolls it and only a sideways drag takes a panel out (DragSource).
import { keymap, Scroll, signal, Text, View } from 'nsh';
import { LogoMark } from '../ui/logo';
import { Button as Press } from 'nsh/base';
import { Icon } from '../ui/icon';
import { DragSource } from '../ui/panel';
import { spot } from '../ui/spot';
import { settingsOpen } from './settings';
import { DownloadApp } from './download';
import { WEB } from '../api';
import { launching, paletteOpen, showLauncher } from '../store';
import { isOpen, open, panels, toggleSide, type PanelDef } from '../panels';
import { t as tr } from 'nsh/i18n';

const keyLabel = (k: string) => {
  try {
    return keymap.label(k);
  } catch {
    return k;
  }
};

function Switch(props: { p: PanelDef }) {
  const on = () => isOpen(props.p.id);
  // dragged off the rail, a panel opens where it is dropped: a side, or another panel's header as a tab
  return (
    <DragSource id={props.p.id}>
      <Press
        // the guide's click on a switch shows the panel (a second click of a person's would hide it)
        ref={spot(`rail-${props.p.id}`, () => () => open(props.p.id))}
        onPress={() => {
          // from Settings, a switch goes back to the panels and shows its own
          if (settingsOpen()) {
            settingsOpen.set(false);
            open(props.p.id);
          } else toggleSide(props.p.id);
        }}
        selected={on() && !settingsOpen()}
        accessibilityLabel={props.p.title}
        class="group items-center gap-(--space-1) py-(--space-2)"
        testID={`rail-${props.p.id}`}
      >
        <View class="h-8 w-14 items-center justify-center rounded-(--radius-full) group-hover:bg-accent group-selected:bg-secondary-container">
          <Icon name={props.p.icon} size={20} tone={on() && !settingsOpen() ? 'on-secondary-container' : 'muted-foreground'} />
          {/* an M3 large badge over the icon's top right: how many wait in it */}
          <If when={props.p.badge?.()}>
            <View
              class="absolute right-(--space-2) top-(--space-0) h-4 min-w-4 items-center justify-center rounded-(--radius-full) bg-primary px-(--space-1)"
              testID={`rail-badge-${props.p.id}`}
            >
              <Text class="text-(length:--type-label-small) leading-(--type-label-small-line) font-medium tabular-nums text-primary-foreground">
                {String(Math.min(props.p.badge!(), 99))}
              </Text>
            </View>
          </If>
        </View>
        <Text class="text-(length:--type-label-small) leading-(--type-label-small-line) font-medium text-muted-foreground group-selected:text-foreground">
          {props.p.title}
        </Text>
      </Press>
    </DragSource>
  );
}

export function Rail() {
  const hovered = signal(false);
  const top = () => panels().filter((p) => p.place === 'side' && !p.bottom);
  const bottom = () => panels().filter((p) => p.place === 'side' && p.bottom);
  return (
    <View class="w-(--rail-width) overflow-hidden rounded-(--radius-lg) bg-surface-container-low" testID="rail">
      {/* the content is at least as tall as the rail, so Settings stays at the bottom; taller, it scrolls */}
      <Scroll class="flex-1" contentStyle={{ flexGrow: 1 }} contentClass="items-center pb-(--space-3) pt-(--space-5)" testID="rail-scroll">
        {/* the MOGA logo: the M3 Expressive soft-burst on its container tile, no letters */}
        {/* hovered, it plays the M3E loading indicator; let go, it morphs back */}
        <View
          class="mb-(--space-3) h-10 w-10 items-center justify-center rounded-(--radius) bg-primary-container"
          onMouseEnter={() => hovered.set(true)}
          onMouseLeave={() => hovered.set(false)}
          testID="rail-logo"
        >
          <LogoMark size={26} playing={hovered} testID="rail-logo-mark" />
        </View>
        {/* the way out of the project, to every project: in the primary colour, so it reads as an action and not a panel */}
        <Press
          ref={spot('rail-home', () => showLauncher)}
          onPress={() => {
            settingsOpen.set(false);
            showLauncher();
          }}
          selected={!!launching()}
          accessibilityLabel={tr('rail.home_hint')}
          tooltip={tr('rail.home_hint')}
          class="group mb-(--space-2) items-center gap-(--space-1) py-(--space-2)"
          testID="rail-home"
        >
          <View class="h-8 w-14 items-center justify-center rounded-(--radius-full) group-hover:bg-accent group-selected:bg-secondary-container">
            <Icon name="house" size={20} tone="primary" />
          </View>
          <Text class="text-(length:--type-label-small) leading-(--type-label-small-line) font-semibold text-primary">{tr('rail.home')}</Text>
        </Press>
        {/* the palette (Ctrl/⌘+K): find an asset, a composition, a panel or a Settings page */}
        <Press
          ref={spot('rail-search', () => () => paletteOpen.set(true))}
          onPress={() => paletteOpen.set(true)}
          selected={paletteOpen()}
          accessibilityLabel={tr('rail.search')}
          tooltip={`${tr('rail.search')} · ${keyLabel('mod+k')}`}
          class="group items-center gap-(--space-1) py-(--space-2)"
          testID="rail-search"
        >
          <View class="h-8 w-14 items-center justify-center rounded-(--radius-full) group-hover:bg-accent group-selected:bg-secondary-container">
            <Icon name="search" size={20} tone={paletteOpen() ? 'on-secondary-container' : 'muted-foreground'} />
          </View>
          <Text class="text-(length:--type-label-small) leading-(--type-label-small-line) font-medium text-muted-foreground group-selected:text-foreground">
            {tr('rail.search')}
          </Text>
        </Press>
        {top().map((p) => (
          <Switch p={p} />
        ))}
        {/* the preview and the panels that start under it (the timeline): each shows or hides from here, wherever it is */}
        {panels()
          .filter((p) => p.place === 'sub')
          .map((p) => (
            <Switch p={p} />
          ))}
        <View class="flex-1" />
        {bottom().map((p) => (
          <Switch p={p} />
        ))}
        {/* the web version points at the desktop app, above Settings */}
        {WEB ? <DownloadApp /> : null}
        <Press
          ref={spot('rail-settings', () => () => settingsOpen.set(true))}
          onPress={() => settingsOpen.set(!settingsOpen())}
          selected={settingsOpen()}
          // in Settings it says how to leave: the same place closes it (as does any switch above, or Esc)
          accessibilityLabel={settingsOpen() ? tr('rail.close_settings') : tr('rail.settings')}
          tooltip={settingsOpen() ? tr('rail.close_settings_hint') : tr('rail.settings')}
          class="group items-center gap-(--space-1) py-(--space-2)"
          testID="rail-settings"
        >
          <View class="h-8 w-14 items-center justify-center rounded-(--radius-full) group-hover:bg-accent group-selected:bg-secondary-container">
            <Icon name={settingsOpen() ? 'x' : 'settings'} size={20} tone={settingsOpen() ? 'on-secondary-container' : 'muted-foreground'} />
          </View>
          <Text class="text-(length:--type-label-small) leading-(--type-label-small-line) font-medium text-muted-foreground group-selected:text-foreground">
            {settingsOpen() ? tr('rail.close') : tr('rail.settings')}
          </Text>
        </Press>
      </Scroll>
    </View>
  );
}
