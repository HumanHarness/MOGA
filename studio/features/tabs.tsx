// The open tabs (compositions, assets, references, compare views, media and docs), browser style. They sit in one
// header: the timeline's while the timeline is shown, else the preview's, so the strip stays where the playhead is.
import { computed, effect, platform, Scroll, signal, Text, untracked, View, type JSX, type ScrollRef } from 'nsh';
import { Button as Press, ContextMenu, MenuItem as MenuRow } from 'nsh/base';
import { Menu } from 'nsh/desktop';
import { t as tr } from 'nsh/i18n';
import { Picker } from '../ui/select';
import { Hint, IconButton } from '../ui/button';
import { Icon, type IconName } from '../ui/icon';
import { active, closeOtherTabs, closeTab, closeTabsRight, info, openTab, references, switchTab, tabs, type Tab } from '../store';
import { isShown } from '../panels';
import { openFormat } from './format';
import { bind, scoped, scopedComputed } from '../scope';

/** The tabs go in the timeline's header while the timeline is shown (beside the preview or alone), else in the preview's. */
export const tabsInTimeline = scopedComputed(() => isShown('timeline'));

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
const DOC_ICON: Record<string, IconName> = { rule: 'ruler', skill: 'slash', code: 'file-code', layer: 'component' };
/** A picture or a sound under media/, by its file's extension. */
export const isSound = (path: string) => /\.(mp3|wav|m4a|aac|ogg|flac|opus)$/i.test(path);
/** A 3D model under media/: its tab shows it turning on the stage, as an asset (ops/project.ts modelAsset). */
export const isModel = (path: string) => /^media\/.+\.(glb|gltf|obj|stl|fbx|ply)$/i.test(path);
const tabIcon = (t: Tab): IconName =>
  t.kind === 'media'
    ? isSound(t.name)
      ? 'mic'
      : isModel(t.name)
        ? 'box'
        : 'image'
    : t.kind === 'doc'
      ? (DOC_ICON[t.name.split(':')[0]] ?? 'file-code')
      : KIND_ICON[t.kind];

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
];

// a tab's drawn menu is open: its hint stays away, or it covers the menu and takes the first Escape
const tabMenuOpen = scoped(false);
// the desktop's own menu: the hint stays away while it is open too, or it shows beside the menu
const popTabMenu = (i: number, at: { x: number; y: number }) => {
  tabMenuOpen.set(true);
  void Promise.resolve(Menu.popup(tabMenu(i), at)).finally(() => tabMenuOpen.set(false));
};
/** Wraps a tab: on the web, where `Menu.popup` does nothing, its right click opens the same items drawn by the app. */
function TabMenu(props: { items: () => TabMenuItem[]; children: JSX.Element }) {
  if (platform.os !== 'web') return props.children;
  return (
    <ContextMenu
      class="min-w-0 shrink"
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

// Browser-style tabs: compositions and assets open side by side; each keeps its own playhead and selection.
/** `add: false` leaves out the + that opens another tab (the timeline's header keeps to its tabs). */
export function OpenTabs(props: { add?: boolean } = {}) {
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
  // the open tabs scroll sideways inside what is left of the header. Arrows show when some are out of view (a mouse
  // wheel does not scroll sideways), the active one is scrolled into view, and + stays outside, always in reach.
  let strip: ScrollRef | undefined;
  const edges: { x: number; width: number }[] = [];
  const x = signal(0);
  const view = signal(0);
  const content = signal(0);
  const max = computed(() => Math.max(0, content() - view()));
  const to = (nx: number) => {
    const v = Math.max(0, Math.min(max(), nx));
    strip?.scrollTo({ x: v, animated: false });
    x.set(v);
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
    if (box.x < now) to(box.x);
    else if (box.x + box.width > now + w) to(box.x + box.width - w + 16);
  });
  return (
    <View class="flex-1 flex-row items-center gap-(--space-1)">
      <If when={x() > 1}>
        <IconButton icon="chevron-left" label={tr('preview.tabs_back')} size="sm" onPress={() => byHand(x() - view() * 0.8)} testID="tabs-back" />
      </If>
      <Scroll
        horizontal
        class="flex-1"
        testID="tab-strip"
        ref={(r) => (strip = r)}
        scrollEventThrottle={50}
        onScroll={bind((e) => x.set(e.offset.x))}
        onWheel={bind(() => byHand())}
        onLayout={bind((e) => view.set(e.bounds.size.width))}
      >
        <View class="flex-row items-center gap-(--space-2) pr-(--space-2)" onLayout={bind((e) => content.set(e.bounds.size.width))}>
          {tabs().map((t, i) => (
            <View
              // a tab is at most 15rem wide: a long name (a compare tab's title is a whole sentence) ends in … and shows whole on hover
              class={`h-9 max-w-60 flex-row items-center rounded-(--radius-full) pr-(--space-2) ${i === active() ? 'bg-surface-container-lowest' : 'hover:bg-accent'}`}
              testID={`tab-${t.kind}-${t.name}`}
              onLayout={bind((e) => (edges[i] = { x: e.bounds.origin.x, width: e.bounds.size.width }))}
            >
              <TabMenu items={() => tabMenu(i)}>
                <Press
                  onPress={() => switchTab(i)}
                  onContextMenu={platform.os === 'web' ? undefined : (e) => popTabMenu(i, e.pagePosition)}
                  selected={i === active()}
                  class="h-9 min-w-0 shrink flex-row items-center gap-(--space-2) pl-(--space-4) pr-(--space-2)"
                  accessibilityLabel={`${KIND_NAME(t.kind)} ${title(t)}`}
                  tooltip={<Hint off={tabMenuOpen()}>{title(t)}</Hint>}
                >
                  <Icon name={tabIcon(t)} size={16} tone={i === active() ? 'primary' : 'muted-foreground'} />
                  <Text
                    class={`min-w-0 shrink truncate text-(length:--type-body-medium) leading-(--type-body-medium-line) ${i === active() ? 'font-medium text-foreground' : 'text-muted-foreground'}`}
                  >
                    {title(t)}
                  </Text>
                </Press>
              </TabMenu>
              <IconButton
                icon="x"
                label={tr('layout.close_panel', { name: title(t) })}
                size="sm"
                onPress={() => closeTab(i)}
                testID={`close-${t.kind}-${t.name}`}
              />
            </View>
          ))}
        </View>
      </Scroll>
      <If when={max() - x() > 1}>
        <IconButton icon="chevron-right" label={tr('preview.tabs_more')} size="sm" onPress={() => byHand(x() + view() * 0.8)} testID="tabs-more" />
      </If>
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
    </View>
  );
}

/** A doc tab's title: a skill as its /name, a code file by its file name, a rule by its id. */
export const docTitle = (item: string) => {
  const [kind, ...rest] = item.split(':');
  const name = rest.join(':');
  if (kind === 'layer') return name.slice(name.lastIndexOf('#') + 1);
  return kind === 'skill' ? '/' + name : kind === 'code' ? name.slice(name.lastIndexOf('/') + 1) : name;
};
