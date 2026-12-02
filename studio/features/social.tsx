// Settings › 社区: where MOGA's people are (studio/social.ts). At the foot of Settings' sections their marks sit in one
// overlapping stack; pressing it opens the page, a list card with a row each: X, the Discord server and Bilibili open in
// the browser, the QQ group (it has no web address) copies its number.
import { Clipboard, openUrl, signal, Text, View } from 'nsh';
import { Button as Press } from 'nsh/base';
import { t as tr } from 'nsh/i18n';
import { Button } from '../ui/button';
import { Icon } from '../ui/icon';
import { PlatformIcon } from '../ui/brand';
import { ListCard, ListRow } from '../ui/list';
import { SOCIALS, type Social } from '../social';

/** How far each mark in the stack tucks under the one before it. */
const OVERLAP = 8;

/** The marks overlapping, each on a disc cut out of the drawer's own tone so the one below shows its edge. */
function Stack() {
  return (
    <View class="flex-row items-center">
      {SOCIALS.map((s, i) => (
        <View
          class="rounded-(--radius-full) bg-surface-container-low p-(--space-1) group-selected:bg-secondary-container"
          style={{ marginLeft: i === 0 ? 0 : -OVERLAP }}
        >
          <View class="h-7 w-7 items-center justify-center rounded-(--radius-full) bg-surface-container-highest">
            <PlatformIcon name={s.mark} size={16} />
          </View>
        </View>
      ))}
    </View>
  );
}

/** The foot of Settings' sections: the stack of marks and 社区, which opens the page. */
export function SocialStack(props: { selected: boolean; onPress: () => void }) {
  return (
    <Press
      onPress={props.onPress}
      selected={props.selected}
      accessibilityLabel={tr('settings.section.community')}
      class="group h-14 flex-row items-center gap-(--space-3) rounded-(--radius-full) px-(--space-4) hover:bg-accent selected:bg-secondary-container"
      testID="settings-nav-community"
    >
      <Stack />
      <Text class="min-w-0 flex-1 truncate text-(length:--type-label-large) leading-(--type-label-large-line) font-medium text-muted-foreground group-selected:text-on-secondary-container">
        {tr('settings.section.community')}
      </Text>
      <Icon name="chevron-right" size={16} tone={props.selected ? 'on-secondary-container' : 'muted-foreground'} />
    </Press>
  );
}

const copied = signal('');
async function copy(s: Social) {
  await Clipboard.writeText(s.copy!).catch(() => {});
  copied.set(s.id);
  setTimeout(() => copied() === s.id && copied.set(''), 1600);
}
const go = (s: Social) => (s.url ? void openUrl(s.url).catch(() => {}) : void copy(s));

/** Each place as a row of one list card: the mark, its name, the handle, and open (or copy, for the QQ group). */
export function SocialPage() {
  return (
    <ListCard testID="social-links">
      {SOCIALS.map((s, i) => (
        <ListRow
          index={i}
          count={SOCIALS.length}
          mark={<PlatformIcon name={s.mark} size={16} />}
          badge={{ box: 'bg-surface-container-highest', ink: 'foreground' }}
          headline={tr(`settings.community.${s.id}`)}
          supporting={s.handle}
          onPress={() => go(s)}
          testID={`social-${s.id}`}
          pressID={`social-${s.id}-row`}
          trailing={
            s.url ? (
              <Button
                label={tr('settings.community.open')}
                icon="external-link"
                variant="tonal"
                size="sm"
                onPress={() => go(s)}
                testID={`social-${s.id}-open`}
              />
            ) : (
              <Button
                label={copied() === s.id ? tr('settings.community.copied') : tr('settings.community.copy')}
                icon={copied() === s.id ? 'check' : 'copy'}
                variant="tonal"
                size="sm"
                onPress={() => void copy(s)}
                testID={`social-${s.id}-copy`}
              />
            )
          }
        />
      ))}
    </ListCard>
  );
}
