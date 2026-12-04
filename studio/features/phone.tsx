// A project's window on a phone: one section at a time, switched by a bar at the foot. 对话 (the conversation; a reply
// that changed the film carries its own before and after, features/turn-compare.tsx, so no preview panel is needed),
// 素材 (the library: bring files in, see what the project holds), 历史 (each change, kept or taken back), 导出 and
// 设置 (keys, the agent, how it looks). On iOS the bar is the system's (nsh/mobile TabBar: UITabBar, Liquid Glass);
// elsewhere it is drawn as Material 3's navigation bar, with the rail's icons.
import { cleanup, platform, safeArea, Text, View, type JSX } from 'nsh';
import { Button as Press, NavPage, NavStack } from 'nsh/base';
import { BackHandler, TabBar } from 'nsh/mobile';
import { t as tr } from 'nsh/i18n';
import { AssetsPane } from './assets';
import { enter } from './assets-folders';
import { folder, parentOf } from './assets-library';
import { ChatPane } from './chat';
import { ExportsPane } from './export';
import { HistoryPane } from './history';
import { PhonePreview } from './phone-preview';
import { PhoneSettings, PhoneSettingsPage } from './phone-settings';
import { phoneSection, phoneSectionId, phoneStack, showSection } from './phone-mode';
import { detachStage } from './preview-stage';
import type { Section as SettingsSection } from './settings';
import { Snackbar } from './snackbar';
import { queue } from './review';
import { sessionsOpen } from '../store';
import { bind } from '../scope';
import { Icon, type IconName } from '../ui/icon';

export { phoneSection, showSection };

type Section = { id: string; title: () => string; icon: IconName; sf: string; render: () => JSX.Element; badge?: () => number };
const SECTIONS: Section[] = [
  { id: 'chat', title: () => tr('panel.chat'), icon: 'message-square', sf: 'bubble.left.and.bubble.right', render: () => <ChatPane /> },
  { id: 'library', title: () => tr('panel.library'), icon: 'shapes', sf: 'square.on.circle', render: () => <AssetsPane /> },
  {
    id: 'history',
    title: () => tr('panel.history'),
    icon: 'rotate-ccw-clock',
    sf: 'clock.arrow.circlepath',
    render: () => <HistoryPane />,
    badge: () => queue().length,
  },
  { id: 'exports', title: () => tr('panel.exports'), icon: 'download', sf: 'square.and.arrow.down', render: () => <ExportsPane /> },
  { id: 'settings', title: () => tr('settings.title'), icon: 'settings', sf: 'gearshape', render: () => <PhoneSettings /> },
];

/** The badge's number, kept to two digits. */
const count = (n: number) => String(Math.min(n, 99));

/** The drawn bar (Android, the web): Material 3's navigation bar, its switches the rail's. */
function DrawnBar() {
  return (
    <View class="flex-row bg-surface-container px-(--space-2) pt-(--space-3)" style={{ paddingBottom: Math.max(safeArea().bottom, 16) }} testID="phone-bar">
      {SECTIONS.map((s, i) => (
        <Press
          onPress={() => phoneSection.set(i)}
          selected={phoneSection() === i}
          accessibilityLabel={s.title()}
          class="group flex-1 items-center gap-(--space-1)"
          testID={`phone-tab-${s.id}`}
        >
          <View class="h-8 w-14 items-center justify-center rounded-(--radius-full) group-selected:bg-secondary-container">
            <Icon name={s.icon} size={20} tone={phoneSection() === i ? 'on-secondary-container' : 'muted-foreground'} />
            <If when={(s.badge?.() ?? 0) > 0}>
              <View class="absolute right-(--space-1) top-(--space-0) h-4 min-w-4 items-center justify-center rounded-(--radius-full) bg-primary px-(--space-1)">
                <Text class="text-(length:--type-label-small) leading-(--type-label-small-line) font-medium tabular-nums text-primary-foreground">
                  {count(s.badge!())}
                </Text>
              </View>
            </If>
          </View>
          <Text class="truncate text-(length:--type-label-medium) leading-(--type-label-medium-line) font-medium text-muted-foreground group-selected:text-foreground">
            {s.title()}
          </Text>
        </Press>
      ))}
    </View>
  );
}

/** The root screen of the phone's NavStack: one section at a time with the bottom bar. */
function PhoneTabs() {
  return (
    <View class="flex-1 bg-surface-container-low" testID="phone">
      <View class="flex-1" style={{ paddingTop: safeArea().top }}>
        {/* each section drawn once and kept, so the conversation keeps its place while the library is looked at */}
        {SECTIONS.map((s, i) => (
          <View class="absolute inset-0" style={{ display: phoneSection() === i ? 'flex' : 'none', top: safeArea().top }} testID={`phone-section-${s.id}`}>
            {s.render()}
          </View>
        ))}
        {/* what just happened: over the section, above the bar */}
        <Snackbar />
      </View>
      {platform.os === 'ios' ? (
        <TabBar
          items={SECTIONS.map((s) => ({ title: s.title(), icon: s.sf, badge: s.badge?.() ? count(s.badge()) : undefined }))}
          selectedIndex={phoneSection()}
          onChange={({ index }) => phoneSection.set(index)}
        />
      ) : (
        <DrawnBar />
      )}
    </View>
  );
}

/** A project's window on a phone: a native NavStack shell with the bottom-bar tabs at the root and secondary pages
 * (full-screen preview, Settings detail pages) pushed with native iOS/Android transitions and predictive back. */
export function PhoneApp() {
  const stack = phoneStack();
  // Android back runs after modals (Dialog/Sheet) and before stacks: let the NavStack pop natively when a secondary
  // page is pushed, and handle in-tab hierarchy (chat sessions, library subfolders, non-home tabs) before exiting.
  const off = BackHandler.on(
    'press',
    bind(() => {
      if (stack.routes().length > 1) return false;
      if (phoneSectionId() === 'chat' && sessionsOpen()) {
        sessionsOpen.set(false);
        return true;
      }
      if (phoneSectionId() === 'library' && folder()) {
        enter(parentOf(folder()));
        return true;
      }
      if (phoneSection() !== 0) {
        phoneSection.set(0);
        return true;
      }
      return false;
    }),
  );
  cleanup(off);
  return (
    <NavStack state={stack} class="flex-1 bg-surface-container-low" testID="phone-stack">
      {(route) =>
        route.kind === 'tabs' ? (
          <NavPage headerVisible={false} class="flex-1 bg-surface-container-low">
            <PhoneTabs />
          </NavPage>
        ) : route.kind === 'preview' ? (
          <NavPage headerVisible={false} hidesBottomBarWhenPushed popOnBack popOnSwipe onDismiss={bind(detachStage)} class="flex-1 bg-surface-container-low">
            <PhonePreview />
          </NavPage>
        ) : (
          <NavPage headerVisible={false} hidesBottomBarWhenPushed popOnBack popOnSwipe class="flex-1 bg-surface-container-low">
            <PhoneSettingsPage id={route.section as SettingsSection} />
          </NavPage>
        )
      }
    </NavStack>
  );
}
