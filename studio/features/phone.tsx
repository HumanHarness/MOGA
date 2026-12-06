// A project's window on a phone, laid out as an editor: the stage always at the top (features/phone-stage.tsx: a swipe
// moves through time, a tap plays), and under it one section at a time, switched by a bar at the foot. 素材 (the
// library: a tap shows the item on the stage), 批注 (pick elements, a stretch, say what should change and send it to the
// AI: features/phone-feedback.tsx), 历史, 导出 and 设置. The conversation is a drawer over the sections, its strip held
// and pulled up or down (or tapped), the bar staying under it, so the person talks with the picture still in sight. On iOS
// the bar is the system's (nsh/mobile TabBar: UITabBar, Liquid Glass); elsewhere it is drawn as Material 3's
// navigation bar, with the rail's icons.
import { cleanup, createAnimatedValue, effect, keyboardFrame, platform, reduceMotion, safeArea, signal, Text, untracked, View, type JSX } from 'nsh';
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
function DrawnBar(props: { go: (i: number) => void }) {
  return (
    <View class="flex-row bg-surface-container px-(--space-2) pt-(--space-3)" style={{ paddingBottom: Math.max(safeArea().bottom, 16) }} testID="phone-bar">
      {SECTIONS.map((s, i) => (
        <Press
          onPress={() => props.go(i)}
          selected={!chatOpen() && phoneSection() === i}
          accessibilityLabel={s.title()}
          class="group flex-1 items-center gap-(--space-1)"
          testID={`phone-tab-${s.id}`}
        >
          <View class="h-8 w-14 items-center justify-center rounded-(--radius-full) group-selected:bg-secondary-container">
            <Icon name={s.icon} size={20} tone={!chatOpen() && phoneSection() === i ? 'on-secondary-container' : 'muted-foreground'} />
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

/** How much of the conversation's drawer shows while it is down: a strip above the bar. */
const PEEK = 56;
/** A drag shorter than this is a tap; a flick faster than this (points a second) goes where it points. */
const SLOP = 6;
const FLICK = 300;

/** The conversation's drawer: a sheet over the sections, the bar under it staying where it is. Down, only its strip
 * shows (the conversation's name); a tap on the strip, or the strip held and pulled, brings it up, and pulled down (or
 * ⌄ in its header, or back) it goes down again. Kept drawn either way: its place, a reply on its way, a half-written
 * message. */
function ChatSheet(props: { height: number }) {
  const y = createAnimatedValue(0);
  const shut = () => Math.max(0, props.height - PEEK);
  const target = () => (chatOpen() ? 0 : shut());
  // up or down from anywhere (the strip, ⌄, back, a section's switch) moves it there; a new height puts it there
  let dragging = false;
  let was = -1;
  effect(() => {
    const to = target();
    const h = props.height;
    untracked(() => {
      if (dragging) return;
      if (was !== h || reduceMotion()) y.set(to);
      else void y.spring(to, { stiffness: 420, damping: 40 });
      was = h;
    });
  });
  let y0 = 0;
  let from = 0;
  let at = 0;
  let last = { y: 0, t: 0 };
  let speed = 0;
  let moved = false;
  const grant = (e: { pageY: number }) => {
    dragging = true;
    moved = false;
    y0 = e.pageY;
    from = target();
    at = from;
    speed = 0;
    last = { y: e.pageY, t: Date.now() };
    void y.stop();
  };
  const move = (e: { pageY: number }) => {
    const dy = e.pageY - y0;
    if (!moved && Math.abs(dy) < SLOP) return;
    moved = true;
    at = Math.max(0, Math.min(shut(), from + dy));
    y.set(at);
    const t = Date.now();
    if (t > last.t) speed = ((e.pageY - last.y) / (t - last.t)) * 1000;
    last = { y: e.pageY, t };
  };
  const release = () => {
    dragging = false;
    // a tap pulls it up or down; a drag goes where it was flicked, or to the nearer end
    const up = !moved ? !chatOpen() : Math.abs(speed) > FLICK ? speed < 0 : at < shut() / 2;
    if (up === chatOpen()) void y.spring(target(), { stiffness: 420, damping: 40 });
    else chatOpen.set(up);
  };
  const end = () => {
    if (dragging) release();
  };
  return (
    <View
      class="absolute left-0 right-0 top-0 overflow-hidden rounded-t-(--radius-xl) bg-surface-container-low"
      style={{ height: props.height, transform: [{ translateY: y }] }}
      testID="phone-chat"
    >
      {/* the strip: held and pulled, or tapped. Down it says which conversation; up, only the grip to pull it down by */}
      <View
        // up, the grip stands on the conversation's own surface; down, the strip is a step above the section under it
        class={chatOpen() ? '' : 'bg-surface-container-high'}
        style={{ height: chatOpen() ? 20 : PEEK }}
        onStartShouldSetResponder={() => true}
        onResponderGrant={grant}
        onResponderMove={move}
        onResponderRelease={release}
        onResponderTerminate={end}
        accessible
        accessibilityLabel={chatOpen() ? tr('phone.chat_close') : tr('panel.chat')}
        testID="phone-chat-peek"
      >
        <View class="items-center pt-(--space-2)">
          <View class="h-1 w-8 rounded-(--radius-full) bg-muted-foreground/40" />
        </View>
        <If when={!chatOpen()}>
          <View class="flex-1 flex-row items-center gap-(--space-3) px-(--space-4)">
            <Icon name="message-square" size={20} tone="foreground" />
            <Text class="text-(length:--type-title-small) leading-(--type-title-small-line) font-medium text-foreground">{tr('panel.chat')}</Text>
            <Text class="min-w-0 flex-1 truncate text-(length:--type-body-medium) leading-(--type-body-medium-line) text-muted-foreground">
              {titleOf(chat()?.title)}
            </Text>
            <Icon name="chevron-up" size={20} tone="muted-foreground" />
          </View>
        </If>
      </View>
      <View class="flex-1">
        <ChatPane />
      </View>
    </View>
  );
}

/** The root screen of the phone's NavStack: the stage, a section under it, the conversation's drawer over the
 * section and the bar at the foot, which stays whether the drawer is up or down. */
function PhoneTabs() {
  const area = signal(0);
  const typing = () => keyboardFrame().height > 0;
  // a section's switch with the drawer up shows that section: the drawer goes down
  const go = (i: number) => {
    phoneSection.set(i);
    chatOpen.set(false);
  };
  return (
    <View class="flex-1 bg-surface-container-low" testID="phone">
      <View class="bg-surface-container-lowest" style={{ height: safeArea().top }} />
      {/* 批注 picks what a tap on the picture lands on; elsewhere a tap plays or pauses */}
      <PhoneStage picking={!chatOpen() && phoneSectionId() === 'feedback'} small={typing()} />
      <View class="flex-1 overflow-hidden" onLayout={bind((e) => area.set(e.bounds.size.height))}>
        {/* each section drawn once and kept, so each keeps its place while another is looked at; its foot clear of the
            drawer's strip, unless a note is being typed (the drawer steps aside then) */}
        <View class="absolute inset-0" style={{ bottom: !chatOpen() && typing() ? 0 : PEEK }}>
          {SECTIONS.map((s, i) => (
            <View class="absolute inset-0" style={{ display: phoneSection() === i ? 'flex' : 'none' }} testID={`phone-section-${s.id}`}>
              {s.render()}
            </View>
          ))}
          {/* what just happened: over the section, above the drawer's strip */}
          <Snackbar />
        </View>
        <View class="absolute inset-0" style={{ pointerEvents: 'box-none', display: !chatOpen() && typing() ? 'none' : 'flex' }}>
          <ChatSheet height={area()} />
        </View>
      </View>
      {/* with the keyboard up, what is typed into (a note, the composer) stands on it: the bar steps aside */}
      <If when={!typing()} else={<View class="bg-surface-container-low" style={{ height: keyboardFrame().height }} />}>
        {platform.os === 'ios' ? (
          <TabBar
            items={SECTIONS.map((s) => ({ title: s.title(), icon: s.sf, badge: s.badge?.() ? count(s.badge()) : undefined }))}
            selectedIndex={phoneSection()}
            onChange={({ index }) => go(index)}
          />
        ) : (
          <DrawnBar go={go} />
        )}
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
