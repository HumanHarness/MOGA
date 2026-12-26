// Settings on a phone (features/phone.tsx): the sections as a list (iOS Settings and Material's list both lead from a
// list to a page), and each section's detail page pushed onto the phone's native NavStack (`PhoneSettingsPage`) so iOS
// swipe-back and Android predictive back return to the list natively. The pages are the desktop's own (`Page`); the
// sections only a desktop has (its shortcuts, its panel layout) are left out.
import { safeArea, Scroll, Text, View } from 'nsh';
import { Button as Press } from 'nsh/base';
import { t as tr } from 'nsh/i18n';
import { IconButton } from '../ui/button';
import { Icon } from '../ui/icon';
import { available, Page, SECTIONS, type Section } from './settings';
import { SocialStack } from './social';
import { closePhoneSettingsPage, openPhoneSettingsPage } from './phone-mode';

/** Sections with no use on a phone: keyboard shortcuts and the desktop's panel layout. */
const DESKTOP_ONLY: Section[] = ['keys', 'panels'];
const LISTED = () => available().filter((x) => x.id !== 'community' && !DESKTOP_ONLY.includes(x.id));

/** The list. In the project's tabs a section opens on the phone's NavStack; from the start screen (home-settings.tsx)
 * `onOpen` shows it in place and `onBack` leads back to the start screen. */
export function PhoneSettings(props: { onOpen?: (id: Section) => void; onBack?: () => void } = {}) {
  const open = (id: Section) => (props.onOpen ? props.onOpen(id) : openPhoneSettingsPage(id));
  return (
    <View class="flex-1" style={props.onBack ? { paddingTop: safeArea().top } : undefined} testID="phone-settings">
      <View class="h-(--panel-header) shrink-0 flex-row items-center gap-(--space-1) px-(--space-2)">
        <If when={props.onBack}>
          <IconButton icon="chevron-left" label={tr('settings.back')} onPress={() => props.onBack!()} testID="phone-settings-home" />
        </If>
        <Text class="flex-1 truncate px-(--space-2) text-(length:--type-title-large) leading-(--type-title-large-line) font-semibold text-foreground">
          {tr('settings.title')}
        </Text>
      </View>
      <Scroll class="min-h-0 flex-1" contentClass="gap-(--space-1) px-(--space-3) pb-(--space-6)" testID="phone-settings-list">
        <Each of={LISTED()} key={(x) => x.id}>
          {(x) => (
            <Press
              onPress={() => open(x().id)}
              accessibilityLabel={x().title}
              class="h-14 flex-row items-center gap-(--space-4) rounded-(--radius-full) px-(--space-5) active:bg-accent"
              testID={`phone-settings-${x().id}`}
            >
              <Icon name={x().icon} size={20} tone="muted-foreground" />
              <Text class="flex-1 text-(length:--type-label-large) leading-(--type-label-large-line) font-medium text-foreground">{x().title}</Text>
              <Icon name="chevron-right" size={18} tone="muted-foreground" />
            </Press>
          )}
        </Each>
        <View class="pt-(--space-3)">
          <SocialStack selected={false} onPress={() => open('community')} />
        </View>
      </Scroll>
    </View>
  );
}

/** A pushed Settings detail screen in the phone's NavStack, with a back button and native swipe/system back. */
export function PhoneSettingsPage(props: { id: Section; onBack?: () => void }) {
  const title = () => SECTIONS.find((x) => x.id === props.id)?.title ?? tr('settings.title');
  return (
    <View class="flex-1 bg-surface-container-low" style={{ paddingTop: safeArea().top }} testID="phone-settings">
      <View class="h-(--panel-header) shrink-0 flex-row items-center gap-(--space-1) px-(--space-2)">
        <IconButton
          icon="chevron-left"
          label={tr('settings.back')}
          onPress={() => (props.onBack ? props.onBack() : closePhoneSettingsPage())}
          testID="phone-settings-back"
        />
        <Text class="flex-1 truncate px-(--space-2) text-(length:--type-title-large) leading-(--type-title-large-line) font-semibold text-foreground">
          {title()}
        </Text>
      </View>
      <Scroll
        class="min-h-0 flex-1"
        contentClass="gap-(--space-3) px-(--space-3)"
        style={{ paddingBottom: Math.max(safeArea().bottom, 24) }}
        testID="phone-settings-page"
      >
        <Page id={props.id} />
      </Scroll>
    </View>
  );
}
