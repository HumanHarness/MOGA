// The Control Rail: one full-height column at the window's left edge, or its right (rail-side.ts). The logo at its top leads out of the project, to
// every project (hovered, it plays and says so). Its switches show the panels (pressing the one already showing never
// hides it: the panel flashes, so the eye finds it; it closes from its header's right-click menu, or its switch's), and
// dragged out they put one where it is dropped: a side, or another panel's header as a tab; dragged along the rail, the
// switch goes in where it is let go (the order is kept, panels.tsx railPanels), and Ctrl/⌘ with its number (1 to 9, top
// down) presses it. Right-clicked, a switch
// offers to open its panel (or close it while it shows), on the desktop to open it in a window of its own, a spot up or
// down the rail, and the header's moves. Search and Settings sit at the bottom, this project's cloud sync above them
// (cloud-panel.tsx); on the web the desktop app's download above those.
// Right-clicked, a switch also offers to take it off the rail (its panel closes with it); the rail's blank space lists
// every switch, checked while it is on the rail, to take one off or put it back (panels.tsx setOnRail), and moves the
// rail to the window's other side.
// The logo and the bottom group (the download on the web, cloud sync, Search, Settings) never move; the switches fill
// the room between them. When they do not all fit (an iPad held sideways, a short window), the ones at the bottom of
// the rail's order go into 更多, the last spot, a list beside the rail of the panels it holds (issue 1394): the order
// a person dragged decides what folds first, and the default order folds properties last of all. Only when even 更多
// has no room does the room between scroll; on a touch screen a swipe up or down scrolls it and only a sideways drag
// takes a panel out (DragSource). While a panel is moved,
// the logo is where it closes: a trash in the error container, filled in the error colour while the panel is over it.
// Let go there, the panel closes as its menu's 关闭 does (ui/panel.tsx dropFor); the logo comes back when the drag ends.
import { colorScheme, computed, keymap, Scroll, signal, Text, View, type ViewRef } from 'nsh';
import { LogoMark } from '../ui/logo';
import { Button as Press, Popover, Tooltip } from 'nsh/base';
import { Hint } from '../ui/button';
import { Icon } from '../ui/icon';
import { CircularProgress } from '../ui/progress';
import { RightMenu, type MenuEntries } from '../ui/menu';
import { DragSource, panelDrag, railMenu, refs } from '../ui/panel';
import { spot } from '../ui/spot';
import { DownloadApp } from './download';
import { RailCloud } from './cloud-panel';
import { WEB } from '../api';
import { launching, paletteOpen, showLauncher } from '../store';
import { railInward, setRailSide } from './rail-side';
import { settingsOpen } from './settings-open';
import { draggingPanel, dropAt, isOpen, onRail, open, panels, pressSwitch, railChoices, railPanels, setOnRail, type PanelDef } from '../panels';
import { keysOf, railAction, shown } from '../shortcuts';
import { bind } from '../scope';
import { t as tr } from 'nsh/i18n';

const keyLabel = (k: string) => {
  try {
    return keymap.label(k);
  } catch {
    return k;
  }
};

/** A switch's tooltip: its name, and the keys that press it while it is one of the first nine. */
function hint(p: PanelDef) {
  const a = railAction(railPanels().findIndex((x) => x.id === p.id));
  const keys = a && shown(keysOf(a));
  return keys ? `${p.title} · ${keys}` : p.title;
}

function Switch(props: { p: PanelDef }) {
  const on = () => isOpen(props.p.id) && !settingsOpen();
  // from Settings, a switch goes back to the panels and shows its own
  const show = () => {
    settingsOpen.set(false);
    open(props.p.id);
  };
  const press = () => pressSwitch(props.p.id);
  const mine = spot(`rail-${props.p.id}`, () => press, { drag: panelDrag(props.p.id) });
  // dragged off the rail, a panel opens where it is dropped: a side, or another panel's header as a tab
  const sw = (
    <DragSource id={props.p.id}>
      <Press
        // the guide presses and drags a switch through the same code as a hand; a drag measures it to go in among them
        ref={bind((r: ViewRef) => {
          if (!props.p.bottom) refs().switches.set(props.p.id, r);
          mine?.(r);
        })}
        onPress={press}
        selected={on()}
        accessibilityLabel={props.p.note?.() ? `${props.p.title} · ${props.p.note()}` : props.p.title}
        tooltip={
          <Hint rail testID={`rail-tip-${props.p.id}`}>
            {hint(props.p)}
          </Hint>
        }
        class="group items-center gap-(--space-1) py-(--space-2)"
        testID={`rail-${props.p.id}`}
      >
        <View
          class={`h-8 w-14 items-center justify-center rounded-(--radius-full) group-hover:bg-accent group-selected:bg-secondary-container ${draggingPanel() === props.p.id ? 'bg-secondary-container' : ''}`}
        >
          {/* while something of its own is under way (files coming into the library), the icon is a ring of how far */}
          {/* If, not a ternary: a ternary makes its ring again at each step (reading the value), which loses the glide and
              shows each step as it comes */}
          <If
            when={props.p.progress?.() !== undefined}
            else={<Icon name={props.p.icon} size={20} tone={on() ? 'on-secondary-container' : 'muted-foreground'} />}
          >
            <CircularProgress
              size={22}
              value={() => props.p.progress?.() ?? null}
              // how far everything coming in has got: it only moves forward while it shows, even as more joins
              hold
              // on the light theme's selected pill (secondary-container) the usual track would vanish
              track={() => (on() && colorScheme() !== 'dark' ? 'surface-container-lowest' : 'secondary-container')}
              testID={`rail-progress-${props.p.id}`}
            />
          </If>
          {/* an M3 small badge: something in it needs a look */}
          <If when={props.p.alert?.() && !props.p.badge?.()}>
            <View class="absolute right-(--space-3) top-(--space-1) h-2 w-2 rounded-(--radius-full) bg-destructive" testID={`rail-alert-${props.p.id}`} />
          </If>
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
  return <RightMenu items={() => railMenu(props.p.id, on, show)}>{sw}</RightMenu>;
}

/** The rail's blank space's right-click menu: every switch it can have, checked while it is on the rail; pressed, one
 * comes back, or goes and its panel closes. Under them, the rail to the window's other side. */
function choices(): MenuEntries {
  return [
    { label: tr('rail.choices'), icon: 'eye', disabled: true },
    { type: 'separator' },
    ...railChoices().map((p) => ({
      label: p.title,
      icon: p.icon,
      checked: onRail(p.id),
      onSelect: () => setOnRail(p.id, !onRail(p.id)),
      testID: `rail-choice-${p.id}`,
    })),
    { type: 'separator' },
    {
      label: railInward() === 'right' ? tr('rail.to_right') : tr('rail.to_left'),
      icon: railInward() === 'right' ? 'panel-right' : 'panel-left',
      onSelect: () => setRailSide(railInward()),
      testID: 'rail-side',
    },
  ];
}

/** 更多: the last spot on a rail too short for every switch, holding those at the bottom of its order. Pressed, the list
 * of their panels beside the rail; it shows selected while one of them shows. */
function More(props: { held: () => PanelDef[] }) {
  const list = signal(false);
  const on = () => props.held().some((p) => isOpen(p.id)) && !settingsOpen();
  const pick = (p: PanelDef) => {
    list.set(false);
    settingsOpen.set(false);
    pressSwitch(p.id);
  };
  return (
    <Popover
      open={list()}
      onOpenChange={({ open: o }) => list.set(o)}
      placement={railInward()}
      align="end"
      offset={8}
      margin={8}
      popupClass="rounded-(--radius-lg) bg-surface-container-high shadow-lg"
      trigger={
        <Press
          ref={spot('rail-more', () => () => list.set(true))}
          selected={on() || list()}
          accessibilityLabel={tr('rail.more')}
          tooltip={
            list() ? undefined : (
              <Hint rail>
                {props
                  .held()
                  .map((p) => p.title)
                  .join(' · ')}
              </Hint>
            )
          }
          class="group items-center gap-(--space-1) py-(--space-2)"
          testID="rail-more"
        >
          <View class="h-8 w-14 items-center justify-center rounded-(--radius-full) group-hover:bg-accent group-selected:bg-secondary-container">
            <Icon name="layout-grid" size={20} tone={on() || list() ? 'on-secondary-container' : 'muted-foreground'} />
            {/* something in a panel it holds needs a look */}
            <If when={props.held().some((p) => p.alert?.() || (p.badge?.() ?? 0) > 0)}>
              <View class="absolute right-(--space-3) top-(--space-1) h-2 w-2 rounded-(--radius-full) bg-destructive" testID="rail-more-alert" />
            </If>
          </View>
          <Text class="text-(length:--type-label-small) leading-(--type-label-small-line) font-medium text-muted-foreground group-selected:text-foreground">
            {tr('rail.more')}
          </Text>
        </Press>
      }
    >
      <View class="w-56 gap-(--space-1) p-(--space-2)" testID="rail-more-list">
        <Each of={props.held()} key={(p: PanelDef) => p.id}>
          {(p: () => PanelDef) => (
            <RightMenu
              items={() =>
                railMenu(
                  p().id,
                  () => isOpen(p().id),
                  () => pick(p()),
                )
              }
            >
              <Press
                onPress={() => pick(p())}
                selected={isOpen(p().id) && !settingsOpen()}
                accessibilityLabel={p().title}
                class="h-12 flex-row items-center gap-(--space-3) rounded-(--radius) px-(--space-3) hover:bg-accent selected:bg-secondary-container"
                testID={`rail-more-${p().id}`}
              >
                <Icon name={p().icon} size={20} tone={isOpen(p().id) && !settingsOpen() ? 'on-secondary-container' : 'muted-foreground'} />
                <Text class="flex-1 text-(length:--type-body-medium) leading-(--type-body-medium-line) text-foreground">{p().title}</Text>
                <Text class="text-(length:--type-label-small) leading-(--type-label-small-line) text-muted-foreground">{hint(p()).split(' · ')[1] ?? ''}</Text>
              </Press>
            </RightMenu>
          )}
        </Each>
      </View>
    </Popover>
  );
}

export function Rail() {
  const hovered = signal(false);
  const goHome = () => {
    settingsOpen.set(false);
    showLauncher();
  };
  const bottom = () => panels().filter((p) => p.place === 'side' && p.bottom);
  const rail = spot('rail');
  const home = spot('rail-home', () => goHome);
  /** A panel is being moved: the logo is its close target; `over`, the panel is over it. */
  const target = () => !!draggingPanel();
  const over = () => !!dropAt()?.hide;
  // how many switches fit between the logo and the bottom group; the rest go into 更多, the last spot
  const room = signal(0);
  const tall = signal(0);
  const fits = computed(() => {
    const all = railPanels();
    const n = tall() > 0 ? Math.floor((room() + 0.5) / tall()) : all.length;
    return all.length <= n ? all.length : Math.max(0, n - 1);
  });
  const shown = () => railPanels().slice(0, fits());
  const held = () => railPanels().slice(fits());
  return (
    <View
      ref={bind((r: ViewRef) => {
        refs().rail = r;
        rail?.(r);
      })}
      class="w-(--rail-width) overflow-hidden rounded-(--radius-lg) bg-surface-container-low"
      testID="rail"
    >
      <View class="items-center pt-(--space-5)">
        {/* the MOGA logo: the M3 Expressive soft-burst on its container tile, no letters. It is the way out of the project,
          to every project (the start screen, which offers the way back): hovered, it plays the M3E loading indicator
          and says where it leads beside it; let go, it morphs back */}
        <Press
          ref={bind((r: ViewRef) => {
            refs().home = r;
            home?.(r);
          })}
          onPress={goHome}
          onMouseEnter={() => hovered.set(true)}
          onMouseLeave={() => hovered.set(false)}
          selected={!!launching()}
          accessibilityLabel={target() ? tr('rail.drop_close') : tr('rail.home_hint')}
          tooltip={
            // while a panel is moved it says what the target does, until the panel is over it (the drop then says it)
            <Tooltip
              open={target() ? !over() : hovered()}
              placement={railInward()}
              class="rounded-(--radius-sm) bg-inverse-surface px-(--space-3) py-(--space-2)"
              testID="rail-home-hint"
            >
              <Text class="text-(length:--type-body-small) leading-(--type-body-small-line) text-inverse-on-surface">
                {target() ? tr('rail.drop_close') : tr('rail.home_hint')}
              </Text>
            </Tooltip>
          }
          class="mb-(--space-3) items-center"
          testID="rail-home"
        >
          <If
            when={target()}
            else={
              <View class="h-10 w-10 items-center justify-center rounded-(--radius) bg-primary-container" testID="rail-logo">
                <LogoMark size={26} playing={hovered} testID="rail-logo-mark" />
              </View>
            }
          >
            {/* the same size as the logo, so the switches under it stay where the drag measured them */}
            <View
              class={`h-10 w-10 items-center justify-center rounded-(--radius) ${over() ? 'bg-destructive' : 'bg-bad'}`}
              testID={over() ? 'rail-hide-over' : 'rail-hide'}
            >
              <Icon name="trash" size={over() ? 24 : 20} tone={over() ? 'destructive-foreground' : 'destructive'} />
            </View>
          </If>
        </Press>
      </View>
      {/* the switches, in the order a person put them (at first those beside the conversation, then the preview and those
          that start under it): each shows from here, wherever it is. Right-clicked off a switch, it lists the switches to
          keep on it */}
      <RightMenu items={choices} class="min-h-0 flex-1" testID="rail-blank">
        <View class="min-h-0 flex-1" onLayout={(e) => room.set(e.bounds.size.height)}>
          <Scroll class="flex-1" contentClass="items-center" testID="rail-scroll">
            <Each of={shown()} key={(p: PanelDef) => p.id}>
              {(p: () => PanelDef) => (
                <View onLayout={(e) => e.bounds.size.height > 0 && tall.set(e.bounds.size.height)}>
                  <Switch p={p()} />
                </View>
              )}
            </Each>
            <If when={held().length > 0}>
              <More held={held} />
            </If>
          </Scroll>
        </View>
      </RightMenu>
      {/* the bottom group never moves: a hairline marks where the switches end */}
      <View class="mx-(--space-3) h-px bg-surface-container-highest" />
      <View class="items-center pb-(--space-3) pt-(--space-1)" testID="rail-bottom">
        <Each of={bottom()} key={(p: PanelDef) => p.id}>
          {(p: () => PanelDef) => <Switch p={p()} />}
        </Each>
        {/* the web version points at the desktop app, above Settings */}
        {WEB ? <DownloadApp /> : null}
        {/* this project's cloud sync: where it stands, and pressed, the panel that manages it */}
        <RailCloud />
        {/* the palette (Ctrl/⌘+K), down by Settings: find a library item, a composition, a panel or a Settings page */}
        <Press
          ref={spot('rail-search', () => () => paletteOpen.set(true))}
          onPress={() => paletteOpen.set(true)}
          selected={paletteOpen()}
          accessibilityLabel={tr('rail.search')}
          tooltip={
            <Hint rail testID="rail-tip-search">
              {`${tr('rail.search')} · ${keyLabel('mod+k')}`}
            </Hint>
          }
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
        <Press
          ref={spot('rail-settings', () => () => settingsOpen.set(true))}
          onPress={() => settingsOpen.set(!settingsOpen())}
          selected={settingsOpen()}
          // in Settings it says how to leave: the same place closes it (as does any switch above, or Esc)
          accessibilityLabel={settingsOpen() ? tr('rail.close_settings') : tr('rail.settings')}
          tooltip={
            <Hint rail testID="rail-tip-settings">
              {settingsOpen() ? tr('rail.close_settings_hint') : tr('rail.settings')}
            </Hint>
          }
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
      </View>
    </View>
  );
}
