// A project's window on a phone, laid out as an editor: the stage always at the top (features/phone-stage.tsx: a swipe
// moves through time, a tap plays), and under it one section at a time, switched by a bar at the foot. 素材 (the
// library: a tap shows the item on the stage), 批注 (pick elements, a stretch, say what should change and send it to the
// AI: features/phone-feedback.tsx), 历史, 导出 and 设置. The conversation is a drawer over the sections, pulled up from
// a strip above the bar and down again from its header, so the person talks with the picture still in sight. On iOS
// the bar is the system's (nsh/mobile TabBar: UITabBar, Liquid Glass); elsewhere it is drawn as Material 3's
// navigation bar, with the rail's icons.
import { cleanup, keyboardFrame, platform, safeArea, Text, View, type JSX } from 'nsh';
import { Button as Press, NavPage, NavStack } from 'nsh/base';
import { BackHandler, TabBar } from 'nsh/mobile';
import { t as tr } from 'nsh/i18n';
import { AssetsPane } from './assets';
import { enter } from './assets-folders';
import { folder, parentOf } from './assets-library';
import { titleOf } from './assignments';
import { ChatPane } from './chat';
import { ExportsPane } from './export';
import { HistoryPane } from './history';
import { PhoneFeedback } from './phone-feedback';
import { PhonePreview } from './phone-preview';
import { PhoneSettings, PhoneSettingsPage } from './phone-settings';
import { PhoneStage } from './phone-stage';
import { chatOpen, phoneSection, phoneSectionId, phoneStack, showSection } from './phone-mode';
import type { Section as SettingsSection } from './settings';
import { Snackbar } from './snackbar';
import { queue } from './review';
import { chat, sessionsOpen } from '../store';
import { bind } from '../scope';
import { Icon, type IconName } from '../ui/icon';

export { phoneSection, showSection };

type Section = { id: string; title: () => string; icon: IconName; sf: string; render: () => JSX.Element; badge?: () => number };
const SECTIONS: Section[] = [
  { id: 'library', title: () => tr('panel.library'), icon: 'shapes', sf: 'square.on.circle', render: () => <AssetsPane /> },
  { id: 'feedback', title: () => tr('phone.feedback'), icon: 'message-square-plus', sf: 'text.bubble', render: () => <PhoneFeedback /> },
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

/** The conversation's drawer, down: a strip above the bar with the conversation's name; a tap pulls it up. */
function ChatPeek() {
  return (
    <Press
      onPress={() => chatOpen.set(true)}
      accessibilityLabel={tr('panel.chat')}
      class="h-12 flex-row items-center gap-(--space-3) rounded-t-(--radius-xl) bg-surface-container-high px-(--space-4)"
      testID="phone-chat-peek"
    >
      <Icon name="message-square" size={20} tone="foreground" />
      <Text class="text-(length:--type-title-small) leading-(--type-title-small-line) font-medium text-foreground">{tr('panel.chat')}</Text>
      <Text class="min-w-0 flex-1 truncate text-(length:--type-body-medium) leading-(--type-body-medium-line) text-muted-foreground">
        {titleOf(chat()?.title)}
      </Text>
      <Icon name="chevron-up" size={20} tone="muted-foreground" />
    </Press>
  );
}

/** The root screen of the phone's NavStack: the stage, a section under it, the conversation's drawer and the bar. */
function PhoneTabs() {
  return (
    <View class="flex-1 bg-surface-container-low" testID="phone">
      <View class="bg-surface-container-lowest" style={{ height: safeArea().top }} />
      {/* 批注 picks what a tap on the picture lands on; elsewhere a tap plays or pauses */}
      <PhoneStage picking={!chatOpen() && phoneSectionId() === 'feedback'} />
      <View class="flex-1">
        {/* each section drawn once and kept, so each keeps its place while another is looked at */}
        {SECTIONS.map((s, i) => (
          <View class="absolute inset-0" style={{ display: phoneSection() === i ? 'flex' : 'none' }} testID={`phone-section-${s.id}`}>
            {s.render()}
          </View>
        ))}
        {/* the conversation, kept drawn (its place, a reply on its way, a half-written message) whether up or down */}
        <View class="absolute inset-0 bg-surface-container-low" style={{ display: chatOpen() ? 'flex' : 'none' }} testID="phone-chat">
          <ChatPane />
        </View>
        {/* what just happened: over the section, above the bar */}
        <Snackbar />
      </View>
      {/* with the keyboard up, what is typed into (a note, the composer) stands on it: the strip and the bar step aside */}
      <If when={!chatOpen() && !keyboardFrame().height}>
        <ChatPeek />
        {platform.os === 'ios' ? (
          <TabBar
            items={SECTIONS.map((s) => ({ title: s.title(), icon: s.sf, badge: s.badge?.() ? count(s.badge()) : undefined }))}
            selectedIndex={phoneSection()}
            onChange={({ index }) => phoneSection.set(index)}
          />
        ) : (
          <DrawnBar />
        )}
      </If>
      <If when={chatOpen() || keyboardFrame().height > 0}>
        <View class="bg-surface-container-low" style={{ height: Math.max(keyboardFrame().height, safeArea().bottom) }} />
      </If>
    </View>
  );
}

/** A project's window on a phone: a native NavStack shell with the stage and bar at the root and secondary pages (a
 * text read full screen, Settings detail pages) pushed with native iOS/Android transitions and predictive back. */
export function PhoneApp() {
  const stack = phoneStack();
  // Android back runs after modals (Dialog/Sheet) and before stacks: let the NavStack pop natively when a secondary
  // page is pushed, and handle the drawer and in-section hierarchy (chat sessions, library subfolders) before exiting.
  const off = BackHandler.on(
    'press',
    bind(() => {
      if (stack.routes().length > 1) return false;
      if (chatOpen() && sessionsOpen()) {
        sessionsOpen.set(false);
        return true;
      }
      if (chatOpen()) {
        chatOpen.set(false);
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
          <NavPage headerVisible={false} hidesBottomBarWhenPushed popOnBack popOnSwipe class="flex-1 bg-surface-container-low">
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
