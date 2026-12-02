// M3 chips: what a message points at (a moment, an example, a mention, a skill), a verdict, a filter.
import { Text, View } from 'nsh';
import { Button } from 'nsh/base';
import { Icon, type IconName, type Tone } from './icon';
import { spot } from './spot';
import { t as tr } from 'nsh/i18n';

/** raised: neutral on a surface that is itself container-high, such as a floating card. */
type ChipTone = 'neutral' | 'raised' | 'primary' | 'good' | 'bad';
const BOX: Record<ChipTone, string> = {
  neutral: 'bg-surface-container-high',
  raised: 'bg-surface-container-highest',
  primary: 'bg-primary-container',
  good: 'bg-good',
  bad: 'bg-bad',
};
const TEXT: Record<ChipTone, string> = {
  neutral: 'text-foreground',
  raised: 'text-foreground',
  primary: 'text-on-primary-container',
  good: 'text-good-foreground',
  bad: 'text-bad-foreground',
};
const ICON: Record<ChipTone, Tone> = {
  neutral: 'muted-foreground',
  raised: 'muted-foreground',
  primary: 'on-primary-container',
  good: 'good-foreground',
  bad: 'bad-foreground',
};

export function Chip(props: {
  label: string;
  icon?: IconName;
  tone?: ChipTone;
  selected?: boolean;
  onPress?: () => void;
  onRemove?: () => void;
  /** sm: a tag in a line of them (a verdict, a score), its label close to its edges. */
  size?: 'sm';
  testID?: string;
}) {
  const tone = (): ChipTone => (props.selected ? 'primary' : (props.tone ?? 'neutral'));
  const body = (
    <View
      class={`flex-row items-center rounded-(--radius-sm) ${props.size === 'sm' ? 'h-6 gap-(--space-1) px-(--space-3)' : 'h-7 gap-(--space-2) px-(--space-3)'} ${BOX[tone()]}`}
    >
      {props.icon ? <Icon name={props.icon} size={16} tone={ICON[tone()]} /> : null}
      <Text
        class={`${props.size === 'sm' ? 'text-(length:--type-label-medium) leading-(--type-label-medium-line)' : 'text-(length:--type-body-small) leading-(--type-body-small-line)'} font-medium ${TEXT[tone()]}`}
      >
        {props.label}
      </Text>
      {props.onRemove ? (
        <Button
          onPress={props.onRemove}
          accessibilityLabel={tr('common.remove', { name: props.label })}
          class="h-5 w-5 items-center justify-center rounded-(--radius-full) hover:bg-accent"
        >
          <View>
            <Icon name="x" size={16} tone={ICON[tone()]} />
          </View>
        </Button>
      ) : null}
    </View>
  );
  return props.onPress ? (
    <Button
      ref={spot(props.testID, () => props.onPress)}
      onPress={props.onPress}
      selected={props.selected}
      testID={props.testID}
      class="rounded-(--radius-sm) p-(--space-0) active:opacity-80"
    >
      {body}
    </Button>
  ) : (
    <View ref={spot(props.testID)} testID={props.testID}>
      {body}
    </View>
  );
}
