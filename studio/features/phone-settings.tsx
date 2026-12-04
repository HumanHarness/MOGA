// Settings on a phone (features/phone.tsx): the sections as a list (iOS Settings and Material's list both lead from a
// list to a page), and a section's page in its place with a back arrow. The pages are the desktop's own (settings.tsx
// `Page`); the sections only a desktop has (its shortcuts, its panel layout) are left out.
import { Scroll, Text, View } from 'nsh';
import { Button as Press } from 'nsh/base';
import { t as tr } from 'nsh/i18n';
import { IconButton } from '../ui/button';
import { Icon } from '../ui/icon';
import { Page, SECTIONS, type Section } from './settings';
import { SocialStack } from './social';
import { scoped } from '../scope';

/** Sections with no use on a phone: keyboard shortcuts and the desktop's panel layout. */
const DESKTOP_ONLY: Section[] = ['keys', 'panels'];
const LISTED = () => SECTIONS.filter((x) => x.id !== 'community' && !DESKTOP_ONLY.includes(x.id));

/** The page open, or null for the list. */
const shown = scoped<Section | null>(null);

export function PhoneSettings() {
  const title = () => SECTIONS.find((x) => x.id === shown())?.title ?? tr('settings.title');
  return (
    <View class="flex-1" testID="phone-settings">
      <View class="h-(--panel-header) shrink-0 flex-row items-center gap-(--space-1) px-(--space-2)">
        <If when={shown()}>
          <IconButton icon="chevron-left" label={tr('settings.back')} onPress={() => shown.set(null)} testID="phone-settings-back" />
        </If>
        <Text class="flex-1 truncate px-(--space-2) text-(length:--type-title-large) leading-(--type-title-large-line) font-semibold text-foreground">
          {title()}
        </Text>
      </View>
      <If
        when={shown()}
        else={
          <Scroll class="min-h-0 flex-1" contentClass="gap-(--space-1) px-(--space-3) pb-(--space-6)" testID="phone-settings-list">
            {LISTED().map((x) => (
              <Press
                onPress={() => shown.set(x.id)}
                accessibilityLabel={x.title}
                class="h-14 flex-row items-center gap-(--space-4) rounded-(--radius-full) px-(--space-5) active:bg-accent"
                testID={`phone-settings-${x.id}`}
              >
                <Icon name={x.icon} size={20} tone="muted-foreground" />
                <Text class="flex-1 text-(length:--type-label-large) leading-(--type-label-large-line) font-medium text-foreground">{x.title}</Text>
                <Icon name="chevron-right" size={18} tone="muted-foreground" />
              </Press>
            ))}
            <View class="pt-(--space-3)">
              <SocialStack selected={false} onPress={() => shown.set('community')} />
            </View>
          </Scroll>
        }
      >
        <Scroll class="min-h-0 flex-1" contentClass="gap-(--space-3) px-(--space-3) pb-(--space-6)" testID="phone-settings-page">
          {shown() ? <Page id={shown()!} /> : null}
        </Scroll>
      </If>
    </View>
  );
}
