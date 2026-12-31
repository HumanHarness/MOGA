// The way in for a new person, at the top of the Home until they have been through the onboarding or put it away: the
// sample project opens and the pointer shows them round. `moga serve` starts on a project of its own, so the list of
// projects is not empty the first time, and cannot be what says that someone is new.
import { Text, View } from 'nsh';
import { t as tr } from 'nsh/i18n';
import { Button } from '../ui/button';
import { onboarded, setOnboarded } from './onboarded';

export function FirstTime(props: { start: () => unknown }) {
  return (
    <If when={onboarded() === false}>
      <View class="flex-row flex-wrap items-center gap-(--space-4) rounded-(--radius-xl) bg-secondary-container p-(--space-6)" testID="first-time">
        <View class="min-w-64 flex-1 gap-(--space-1)">
          <Text class="text-(length:--type-title-medium) leading-(--type-title-medium-line) font-semibold text-on-secondary-container">
            {tr('guide.onboarding_title')}
          </Text>
          <Text class="text-(length:--type-body-medium) leading-(--type-body-medium-line) text-on-secondary-container">{tr('home.first_time')}</Text>
        </View>
        <View class="flex-row items-center gap-(--space-2)">
          <Button label={tr('home.first_time_no')} variant="text" size="sm" onPress={setOnboarded} testID="first-time-no" />
          <Button label={tr('home.first_time_start')} icon="mouse-pointer-click" size="sm" onPress={() => void props.start()} testID="first-time-start" />
        </View>
      </View>
    </If>
  );
}
