// One of the Exports panel's offers while its list is empty (features/export.tsx): an icon, what it makes, and what
// goes in it.
import { Text, View } from 'nsh';
import { Button as Press } from 'nsh/base';
import { Icon } from '../ui/icon';
import { spot } from '../ui/spot';

const small = 'tabular-nums text-(length:--type-body-small) leading-(--type-body-small-line) text-muted-foreground';

/** One small offer: an icon, what it makes, and what goes in it. */
export function Offer(props: { icon: 'file-code' | 'shapes' | 'layers'; title: string; body: string; onPress: () => void; testID: string }) {
  return (
    <Press
      class="min-w-40 flex-1 gap-(--space-2) rounded-(--radius-lg) bg-surface-container-high p-(--space-4) hover:bg-surface-container-highest"
      onPress={props.onPress}
      ref={spot(props.testID, () => props.onPress)}
      testID={props.testID}
    >
      <View class="h-9 w-9 items-center justify-center rounded-(--radius) bg-surface-container-lowest">
        <Icon name={props.icon} size={20} tone="primary" />
      </View>
      <Text class="text-(length:--type-body-medium) leading-(--type-body-medium-line) font-medium text-foreground">{props.title}</Text>
      <Text class={small}>{props.body}</Text>
    </Press>
  );
}

/** A frame's shape as a ratio of whole numbers (1920×1080 is 16:9), as an offer's card says it. */
export const aspect = (w: number, h: number) => {
  const g = (a: number, b: number): number => (b ? g(b, a % b) : a);
  const d = g(w, h) || 1;
  return `${w / d}:${h / d}`;
};
