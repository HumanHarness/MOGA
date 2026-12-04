// A project's window on a phone: one section at a time, switched by a bar at the foot. 对话 (the conversation; a reply
// that changed the film carries its own before and after, features/turn-compare.tsx, so no preview panel is needed),
// 素材 (the library: bring files in, see what the project holds), 历史 (each change, kept or taken back), 导出 and
// 设置 (keys, the agent, how it looks). On iOS the bar is the system's (nsh/mobile TabBar: UITabBar, Liquid Glass);
// elsewhere it is drawn as Material 3's navigation bar, with the rail's icons.
import { platform, safeArea, Text, View, type JSX } from 'nsh';
import { Button as Press } from 'nsh/base';
import { TabBar } from 'nsh/mobile';
import { t as tr } from 'nsh/i18n';
import { AssetsPane } from './assets';
import { ChatPane } from './chat';
import { ExportsPane } from './export';
import { FeedbackHistoryPane } from './feedback-history';
import { PhoneSettings } from './phone-settings';
import { Snackbar } from './snackbar';
import { queue } from './review';
import { Icon, type IconName } from '../ui/icon';
import { scoped } from '../scope';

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
  { id: 'settings', title: () => tr('settings.title'), icon: 'settings', sf: 'gearshape', render: () => <PhoneSettings /> },
];

/** The section showing, by its place in the bar. */
export const phoneSection = scoped(0);
/** Shows a section by its id (`chat`, `library`, `history`, `exports`, `settings`). */
export const showSection = (id: string) =>
  phoneSection.set(
    Math.max(
      0,
      SECTIONS.findIndex((s) => s.id === id),
    ),
  );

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

/** A project's window on a phone: the section, and the bar that switches it. */
export function PhoneApp() {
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
