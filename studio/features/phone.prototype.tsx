// PROTOTYPE (throwaway, not for main): the Studio on a phone. One section at a time, switched by a bar at the foot:
// 对话 (the conversation, with each reply's before/after in it: chat-compare.prototype.tsx, variant C), 素材 (the
// library), 历史 and 导出. On iOS and Android the bar is the system's own (nsh/mobile TabBar: UITabBar, Material 3's
// navigation bar); elsewhere (the web pictures) it is drawn as the M3 navigation bar from the rail's switches.
// On on a phone, or with Storage `moga.prototype.phone` = on (phone-mode.prototype.ts).
import { platform, Text, View, type JSX } from 'nsh';
import { Button as Press } from 'nsh/base';
import { isAvailable, TabBar } from 'nsh/mobile';
import { t as tr } from 'nsh/i18n';
import { AssetsPane } from './assets';
import { ChatPane } from './chat';
import { ExportsPane } from './export';
import { FeedbackHistoryPane } from './feedback-history';
import { Icon, type IconName } from '../ui/icon';
import { scoped } from '../scope';
import { queue } from './review';

export { decided, phone } from './phone-mode.prototype';

type Section = { id: string; title: () => string; icon: IconName; sf: string; render: () => JSX.Element; badge?: () => number };
const SECTIONS: Section[] = [
  { id: 'chat', title: () => tr('panel.chat'), icon: 'message-square', sf: 'bubble.left.and.bubble.right', render: () => <ChatPane /> },
  { id: 'library', title: () => tr('panel.library'), icon: 'shapes', sf: 'square.on.circle', render: () => <AssetsPane /> },
  {
    id: 'history',
    title: () => tr('panel.history'),
    icon: 'rotate-ccw-clock',
    sf: 'clock.arrow.circlepath',
    render: () => <FeedbackHistoryPane />,
    badge: () => queue().length,
  },
  { id: 'exports', title: () => tr('panel.exports'), icon: 'download', sf: 'square.and.arrow.down', render: () => <ExportsPane /> },
];

const section = scoped(0);

/** The drawn bar (the web, the desktop at phone width): M3's navigation bar, its switches the rail's. */
function DrawnBar() {
  return (
    <View class="flex-row bg-surface-container px-(--space-2) pb-(--space-3) pt-(--space-2)" testID="phone-bar">
      {SECTIONS.map((s, i) => (
        <Press
          onPress={() => section.set(i)}
          selected={section() === i}
          accessibilityLabel={s.title()}
          class="group flex-1 items-center gap-(--space-1)"
          testID={`phone-tab-${s.id}`}
        >
          <View class="h-8 w-16 items-center justify-center rounded-(--radius-full) group-selected:bg-secondary-container">
            <Icon name={s.icon} size={20} tone={section() === i ? 'on-secondary-container' : 'muted-foreground'} />
            <If when={(s.badge?.() ?? 0) > 0}>
              <View class="absolute right-(--space-3) top-(--space-0) h-4 min-w-4 items-center justify-center rounded-(--radius-full) bg-primary px-(--space-1)">
                <Text class="text-(length:--type-label-small) leading-(--type-label-small-line) font-medium tabular-nums text-primary-foreground">
                  {String(Math.min(s.badge!(), 99))}
                </Text>
              </View>
            </If>
          </View>
          <Text class="text-(length:--type-label-medium) leading-(--type-label-medium-line) font-medium text-muted-foreground group-selected:text-foreground">
            {s.title()}
          </Text>
        </Press>
      ))}
    </View>
  );
}

/** A project's window on a phone: the section, and the bar that switches it. */
export function PhoneApp() {
  return (
    <View class="flex-1 bg-surface-container-low" testID="phone">
      <View class="flex-1 pt-(--space-2)">
        {/* each section drawn once and kept, so the conversation keeps its place when the library is looked at */}
        {SECTIONS.map((s, i) => (
          <View class="absolute inset-0" style={{ display: section() === i ? 'flex' : 'none' }}>
            {s.render()}
          </View>
        ))}
      </View>
      {isAvailable ? (
        <TabBar
          items={SECTIONS.map((s) => ({
            title: s.title(),
            icon: platform.select({ ios: s.sf, android: s.icon }) ?? s.icon,
            badge: s.badge?.() ? String(s.badge()) : undefined,
          }))}
          selectedIndex={section()}
          onChange={({ index }) => section.set(index)}
        />
      ) : (
        <DrawnBar />
      )}
    </View>
  );
}
