// M3 buttons on nsh/base Button: filled, tonal, outlined and text; icon buttons standard, tonal and filled.
// Pill shaped (M3 Expressive), 40 pt tall, label-large type. Pages pick a variant; they never style a button.
import { Text, View } from 'nsh';
import { Button as BaseButton, Tooltip } from 'nsh/base';
import { Icon, type IconName, type Tone } from './icon';
import { spot } from './spot';

type Variant = 'filled' | 'tonal' | 'outlined' | 'text' | 'danger';
const SURFACE: Record<Variant, string> = {
  filled: 'bg-primary hover:bg-primary/90 active:bg-primary/80',
  tonal: 'bg-secondary hover:bg-secondary/80 active:bg-secondary/70',
  outlined: 'bg-surface-container-high hover:bg-surface-container-highest active:bg-muted',
  text: 'hover:bg-accent active:bg-muted',
  danger: 'bg-bad hover:bg-bad/80 active:bg-bad/70',
};
const LABEL: Record<Variant, string> = {
  filled: 'text-primary-foreground',
  tonal: 'text-secondary-foreground',
  outlined: 'text-primary',
  text: 'text-primary',
  danger: 'text-bad-foreground',
};
const TONE: Record<Variant, Tone> = {
  filled: 'primary-foreground',
  tonal: 'secondary-foreground',
  outlined: 'primary',
  text: 'primary',
  danger: 'bad-foreground',
};

export function Button(props: {
  label: string;
  /** Says more than the label, when the label alone is ambiguous on screen (a row's 打开). */
  accessibilityLabel?: string;
  variant?: Variant;
  icon?: IconName;
  size?: 'sm' | 'md';
  /** The leading half of an M3 split button: its outer corners half its height (large at sm, 32 px; large-increased at
   * md, 40 px), its right corners extra-small against the menu half (Picker split, the same size). Not radius-full: a 9999 px corner beside a 4 px one makes the
   * renderer scale both down, and the small one goes square. */
  split?: boolean;
  disabled?: boolean;
  onPress?: () => void;
  testID?: string;
}) {
  // read in the markup, so a variant that follows a signal (a chosen verdict) restyles the button
  const v = () => props.variant ?? 'filled';
  const sm = props.size === 'sm';
  return (
    <BaseButton
      ref={spot(props.testID, () => (props.disabled ? undefined : props.onPress))}
      onPress={props.onPress}
      disabled={props.disabled}
      accessibilityLabel={props.accessibilityLabel ?? props.label}
      testID={props.testID}
      class={`flex-row items-center justify-center gap-(--space-3) ${props.split ? `${sm ? 'rounded-l-(--radius-lg)' : 'rounded-l-(--radius-lg-increased)'} rounded-r-(--radius-xs)` : 'rounded-(--radius-full)'} ${sm ? 'h-8 px-(--space-4)' : 'h-10 px-(--space-6)'} ${SURFACE[v()]} disabled:opacity-40`}
    >
      {props.icon ? <Icon name={props.icon} size={sm ? 16 : 18} tone={TONE[v()]} /> : null}
      <Text
        class={`${sm ? 'text-(length:--type-body-small) leading-(--type-body-small-line)' : 'text-(length:--type-body-medium) leading-(--type-body-medium-line)'} font-medium ${LABEL[v()]}`}
      >
        {props.label}
      </Text>
    </BaseButton>
  );
}

type IconVariant = 'standard' | 'tonal' | 'filled';
/** The bubble an icon button names itself in; `off` keeps it away (a menu is open over it). */
export function Hint(props: { children: string; off?: boolean }) {
  return (
    <Tooltip class="max-w-72 rounded-(--radius-sm) bg-inverse-surface px-(--space-3) py-(--space-2)" delay={400} disabled={props.off}>
      <Text class="text-(length:--type-body-small) leading-(--type-body-small-line) text-inverse-on-surface">{props.children}</Text>
    </Tooltip>
  );
}

export function IconButton(props: {
  icon: IconName;
  label: string;
  variant?: IconVariant;
  selected?: boolean;
  disabled?: boolean;
  size?: 'sm' | 'md';
  onPress?: () => void;
  testID?: string;
}) {
  const v = () => props.variant ?? 'standard';
  const surface = () =>
    props.selected
      ? 'bg-primary active:bg-primary/80'
      : v() === 'filled'
        ? 'bg-primary hover:bg-primary/90 active:bg-primary/80'
        : v() === 'tonal'
          ? 'bg-secondary hover:bg-secondary/80 active:bg-secondary/70'
          : 'hover:bg-accent active:bg-muted';
  const tone = (): Tone => (props.selected || v() === 'filled' ? 'primary-foreground' : v() === 'tonal' ? 'secondary-foreground' : 'muted-foreground');
  const box = props.size === 'sm' ? 'h-8 w-8' : 'h-10 w-10';
  return (
    <BaseButton
      ref={spot(props.testID, () => (props.disabled ? undefined : props.onPress))}
      onPress={props.onPress}
      disabled={props.disabled}
      selected={props.selected}
      accessibilityLabel={props.label}
      testID={props.testID}
      class={`items-center justify-center rounded-(--radius-full) ${box} ${surface()} disabled:opacity-40`}
      // an icon alone says what it does on hover (and on keyboard focus)
      tooltip={<Hint>{props.label}</Hint>}
    >
      <View>
        <Icon name={props.icon} size={props.size === 'sm' ? 16 : 20} tone={tone()} />
      </View>
    </BaseButton>
  );
}

/**
 * An M3 Expressive connected button group: icon buttons side by side, 2 px apart, read as one shape. The outer corners
 * are half the height (the group's ends are round), where two buttons meet the corners are extra-small. Each names
 * itself on hover, as an icon button does.
 */
export function ButtonGroup(props: { items: { icon: IconName; label: string; onPress: () => void; testID?: string }[]; testID?: string }) {
  const n = () => props.items.length;
  // not radius-full at the ends: a 9999 px corner beside a 4 px one makes the renderer scale both down (see split)
  const corners = (i: number) =>
    `${i === 0 ? 'rounded-l-(--radius-lg)' : 'rounded-l-(--radius-xs)'} ${i === n() - 1 ? 'rounded-r-(--radius-lg)' : 'rounded-r-(--radius-xs)'}`;
  return (
    <View class="flex-row items-center gap-(--space-1)" testID={props.testID}>
      {props.items.map((it, i) => (
        <BaseButton
          ref={spot(it.testID, () => it.onPress)}
          onPress={it.onPress}
          accessibilityLabel={it.label}
          testID={it.testID}
          class={`h-8 w-10 items-center justify-center ${corners(i)} bg-secondary-container hover:bg-secondary-container/80 active:bg-secondary-container/70`}
          tooltip={<Hint>{it.label}</Hint>}
        >
          <View>
            <Icon name={it.icon} size={16} tone="on-secondary-container" />
          </View>
        </BaseButton>
      ))}
    </View>
  );
}
