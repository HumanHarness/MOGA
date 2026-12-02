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
 * An M3 Expressive floating toolbar: a pill of standard icon buttons on a raised surface, floating over what it acts on
 * (mounted on a list row while it is hovered or picked). Each button names itself on hover.
 */
export function FloatingToolbar(props: { items: { icon: IconName; label: string; onPress: () => void; testID?: string }[]; testID?: string }) {
  return (
    <View class="flex-row items-center gap-(--space-1) rounded-(--radius-full) bg-secondary-container p-(--space-1) shadow-lg" testID={props.testID}>
      {props.items.map((it) => (
        <IconButton icon={it.icon} label={it.label} size="sm" onPress={it.onPress} testID={it.testID} />
      ))}
    </View>
  );
}

type Verdict = 'good' | 'bad';
const VERDICT: Record<Verdict, { off: string; on: string; offIcon: Tone; onIcon: Tone }> = {
  good: { off: 'bg-good hover:bg-good/70 active:bg-good/50', on: 'bg-good-foreground hover:bg-good-foreground/90', offIcon: 'good-foreground', onIcon: 'good' },
  bad: { off: 'bg-bad hover:bg-bad/70 active:bg-bad/50', on: 'bg-bad-foreground hover:bg-bad-foreground/90', offIcon: 'bad-foreground', onIcon: 'bad' },
};
/** Good and bad as the two halves of a split button (Button split's shape: outer corners large-increased, inner ones
 * extra-small, 2 px apart), green and red; the chosen half turns deep green or deep red. A press on the chosen half
 * takes it back. */
export function VerdictSplit(props: {
  value: Verdict | null;
  onChange: (v: Verdict | null) => void;
  labels: Record<Verdict, string>;
  testIDs?: Record<Verdict, string>;
}) {
  const half = (v: Verdict, corners: string) => {
    const on = () => props.value === v;
    const press = () => props.onChange(on() ? null : v);
    return (
      <BaseButton
        ref={spot(props.testIDs?.[v], () => press)}
        onPress={press}
        selected={on()}
        accessibilityLabel={props.labels[v]}
        testID={props.testIDs?.[v]}
        tooltip={<Hint>{props.labels[v]}</Hint>}
        class={`h-10 w-12 items-center justify-center ${corners} ${on() ? VERDICT[v].on : VERDICT[v].off}`}
      >
        <Icon name={v === 'good' ? 'thumbs-up' : 'thumbs-down'} size={18} tone={on() ? VERDICT[v].onIcon : VERDICT[v].offIcon} />
      </BaseButton>
    );
  };
  return (
    <View class="flex-row items-center gap-(--space-1)">
      {half('good', 'rounded-l-(--radius-lg-increased) rounded-r-(--radius-xs)')}
      {half('bad', 'rounded-l-(--radius-xs) rounded-r-(--radius-lg-increased)')}
    </View>
  );
}
