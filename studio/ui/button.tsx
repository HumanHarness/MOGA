// M3 buttons on nsh/base Button: filled, tonal, outlined and text; icon buttons standard, tonal and filled.
// Pill shaped (M3 Expressive), 40 pt tall, label-large type. Pages pick a variant; they never style a button.
import { DISABLED } from './cursors';
import { context, LayoutAnimation, signal, Text, View, type Accessor } from 'nsh';
import { Button as BaseButton, Tooltip } from 'nsh/base';
import { menuShowing } from './menu';
import { Icon, type IconName, type Tone } from './icon';
import { spot } from './spot';
import { progressFrames } from './progress';
import { KeyCap } from './keycap';
import { carrying } from './carrying';
import { railInward } from '../features/rail-side';

/** danger-text: a text button for an action that ends something (退出登录), in the error colour. */
type Variant = 'filled' | 'tonal' | 'outlined' | 'text' | 'danger' | 'danger-text';
const SURFACE: Record<Variant, string> = {
  filled: 'bg-primary hover:bg-primary/90 active:bg-primary/80',
  tonal: 'bg-secondary hover:bg-secondary/80 active:bg-secondary/70',
  outlined: 'bg-surface-container-high hover:bg-surface-container-highest active:bg-muted',
  text: 'hover:bg-accent active:bg-muted',
  danger: 'bg-bad hover:bg-bad/80 active:bg-bad/70',
  'danger-text': 'hover:bg-destructive/10 active:bg-destructive/20',
};
const LABEL: Record<Variant, string> = {
  filled: 'text-primary-foreground',
  tonal: 'text-secondary-foreground',
  outlined: 'text-primary',
  text: 'text-primary',
  danger: 'text-bad-foreground',
  'danger-text': 'text-destructive',
};
const TONE: Record<Variant, Tone> = {
  filled: 'primary-foreground',
  tonal: 'secondary-foreground',
  outlined: 'primary',
  text: 'primary',
  danger: 'bad-foreground',
  'danger-text': 'destructive',
};

export function Button(props: {
  label: string;
  /** Says more than the label, when the label alone is ambiguous on screen (a row's 打开). */
  accessibilityLabel?: string;
  variant?: Variant;
  icon?: IconName;
  /** A second, smaller icon over the icon's lower right corner: where it goes (发消息: the chat, sent). */
  iconBadge?: IconName;
  /** sm 32 px, md 40 px, lg 44 px (a finger's: ui/touch.ts). */
  size?: 'sm' | 'md' | 'lg';
  /** The leading half of an M3 split button: its outer corners half its height (large at sm, 32 px; large-increased at
   * md, 40 px), its right corners extra-small against the menu half (Picker split, the same size). Not radius-full: a 9999 px corner beside a 4 px one makes the
   * renderer scale both down, and the small one goes square. */
  split?: boolean | 'end';
  /** Its icon alone, where there is no room for its label, or with `count` beside it; the label stays its accessible name. */
  wordless?: boolean;
  count?: number;
  disabled?: boolean;
  onPress?: () => void;
  onPressDown?: () => void;
  onPressUp?: () => void;
  /** The key that presses it, drawn on it after the label (ui/keycap.tsx), instead of words about it elsewhere. */
  shortcut?: string;
  testID?: string;
}) {
  // the trailing half (\`split="end"\`) mirrors it: its right corners round, its left ones against the leading half
  const corners = () => {
    const outer = props.size === 'sm' ? '(--radius-lg)' : '(--radius-lg-increased)';
    if (props.split === 'end') return `rounded-l-(--radius-xs) rounded-r-${outer}`;
    if (props.split) return `rounded-l-${outer} rounded-r-(--radius-xs)`;
    return 'rounded-(--radius-full)';
  };
  // read in the markup, so a variant that follows a signal (a chosen verdict) restyles the button
  const v = () => props.variant ?? 'filled';
  const sm = props.size === 'sm';
  return (
    <BaseButton
      ref={spot(props.testID, () => (props.disabled ? undefined : props.onPress))}
      onPress={props.onPress}
      onPressDown={props.onPressDown}
      onPressUp={props.onPressUp}
      disabled={props.disabled}
      // it takes no press now: say so before the press
      style={props.disabled ? { cursor: DISABLED } : undefined}
      accessibilityLabel={props.accessibilityLabel ?? props.label}
      testID={props.testID}
      class={`max-w-full min-w-0 flex-row items-center justify-center gap-(--space-3) ${corners()} ${sm ? 'h-8' : props.size === 'lg' ? 'h-11' : 'h-10'} ${props.wordless && !props.count ? (sm ? 'w-8' : props.size === 'lg' ? 'w-11' : 'w-10') : sm || props.wordless ? 'px-(--space-4)' : 'px-(--space-6)'} ${SURFACE[v()]} disabled:opacity-40`}
    >
      {props.icon ? (
        <View class="shrink-0">
          <Icon name={props.icon} size={sm ? 16 : 18} tone={TONE[v()]} />
          {props.iconBadge ? (
            <View
              class={`absolute -bottom-(--space-2) -right-(--space-2) rounded-(--radius-full) p-(--space-1) ${SURFACE[v()].split(' ')[0]}`}
              style={{ pointerEvents: 'none' }}
            >
              <Icon name={props.iconBadge} size={10} tone={TONE[v()]} />
            </View>
          ) : null}
        </View>
      ) : null}
      {/* a label longer than the room it has (回到 and a long project's name) ends in …, the button no wider than its row */}
      <If when={!props.wordless || props.count}>
        <Text
          class={`min-w-0 shrink truncate tabular-nums ${sm ? 'text-(length:--type-body-small) leading-(--type-body-small-line)' : 'text-(length:--type-body-medium) leading-(--type-body-medium-line)'} font-medium ${LABEL[v()]}`}
        >
          {props.wordless ? props.count : props.label}
        </Text>
      </If>
      {props.shortcut ? <KeyCap k={props.shortcut} on={v() === 'filled' ? 'primary' : 'surface'} testID={props.testID && `${props.testID}-key`} /> : null}
    </BaseButton>
  );
}

/** The next change of a button that turns into a progress bar, or back, moves on a spring instead of a cut. */
export const morphNext = () =>
  LayoutAnimation.configureNext({ duration: 320, update: { type: 'spring', springDamping: 0.85 }, create: { type: 'easeInEaseOut', property: 'opacity' } });

/** A tonal button that becomes its own progress bar while what it started runs (opening a copy of a project): the same
 * pill grows across the row, fills from the left as `value` (0..1; null: not known yet) goes, says how far on its
 * right, and a press then cancels. Call morphNext() before `running` changes, so the pill grows rather than jumps. */
export function ProgressButton(props: {
  label: string;
  icon: IconName;
  running: boolean;
  value: Accessor<number | null>;
  /** How far it has got, on the bar's right (12 MB / 37 MB · 32%). */
  status: string;
  cancelLabel: string;
  disabled?: boolean;
  onPress: () => void;
  onCancel: () => void;
  testID?: string;
}) {
  return (
    <View class={`flex-row ${props.running ? '' : 'justify-end'}`}>
      <BaseButton
        ref={spot(props.testID, () => (props.disabled ? undefined : props.running ? props.onCancel : props.onPress))}
        onPress={() => (props.running ? props.onCancel() : props.onPress())}
        disabled={props.disabled && !props.running}
        style={props.disabled && !props.running ? { cursor: DISABLED } : undefined}
        accessibilityLabel={props.running ? props.cancelLabel : props.label}
        testID={props.testID}
        class={`h-8 flex-row items-center gap-(--space-2) overflow-hidden rounded-(--radius-full) px-(--space-4) ${props.running ? 'flex-1 bg-secondary' : SURFACE.tonal} disabled:opacity-40`}
      >
        {props.running ? <ProgressFill value={props.value} testID={props.testID && `${props.testID}-fill`} /> : null}
        <Icon name={props.running ? 'x' : props.icon} size={16} tone="secondary-foreground" />
        <Text
          class={`${props.running ? 'flex-1 truncate text-right tabular-nums' : ''} text-(length:--type-body-small) leading-(--type-body-small-line) font-medium text-secondary-foreground`}
          testID={props.testID && `${props.testID}-label`}
        >
          {props.running ? props.status : props.label}
        </Text>
      </BaseButton>
    </View>
  );
}

/** The pill's fill, gliding to each step as the linear indicator's line does (ui/progress-follow.ts). */
function ProgressFill(props: { value: Accessor<number | null>; testID?: string }) {
  const f = progressFrames(props.value);
  return <View class="absolute inset-y-0 left-0 bg-primary/25" style={{ width: `${(f.shown() ?? 0) * 100}%` }} testID={props.testID} />;
}

/** `danger`: a press that destroys, asked once more (filled in the bad colour). */
type IconVariant = 'standard' | 'tonal' | 'filled' | 'danger';
/** The bubble an icon button names itself in: what a `tooltip` is given wherever it is only words, which NSH shows in an
 * element alone. `off` keeps it away (a menu is open over it); `rail`: beside a switch of the Control Rail, not over it. */
export function Hint(props: { children: string; off?: boolean; rail?: boolean; testID?: string }) {
  return (
    <Tooltip
      class="max-w-72 rounded-(--radius-sm) bg-inverse-surface px-(--space-3) py-(--space-2)"
      placement={props.rail ? railInward() : undefined}
      delay={props.rail ? 600 : 400}
      testID={props.testID}
      disabled={props.off || menuShowing() || carrying()}
    >
      <Text class="text-(length:--type-body-small) leading-(--type-body-small-line) text-inverse-on-surface">{props.children}</Text>
    </Tooltip>
  );
}

/* A button's bubble is made once, beside the button, never in its `tooltip` itself: a button reads all it is given again
 * when any of it may have changed, so one written there was made anew each time, for every button of a list of layers
 * (#1834). Its words follow by themselves. */

/** A single icon action moved into a menu shows its existing accessible name beside the icon. */
export const ButtonWords = context(false);

export function IconButton(props: {
  icon: IconName;
  label: string;
  variant?: IconVariant;
  /** Nested in a selected row, with the same corners as its fields. */
  inset?: boolean;
  selected?: boolean;
  disabled?: boolean;
  /** sm 32 px, md 40 px, lg 44 px (a finger's: ui/touch.ts). */
  size?: 'sm' | 'md' | 'lg';
  /** The icon's own colour on a standard button, when it warns (a file that is missing). */
  tone?: Tone;
  /** What its tooltip says, when more than its label (its keys); the label stays its accessible name. */
  hint?: string;
  onPress?: () => void;
  onPressDown?: () => void;
  onPressUp?: () => void;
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
          : v() === 'danger'
            ? 'bg-bad hover:bg-bad/90 active:bg-bad/80'
            : 'hover:bg-accent active:bg-muted';
  const tone = (): Tone =>
    props.selected || v() === 'filled'
      ? 'primary-foreground'
      : v() === 'tonal'
        ? 'secondary-foreground'
        : v() === 'danger'
          ? 'bad-foreground'
          : (props.tone ?? 'muted-foreground');
  const words = ButtonWords();
  // an icon alone says what it does on hover (and on keyboard focus)
  const tip = <Hint>{props.hint ?? props.label}</Hint>;
  const box = words ? 'h-9 flex-row gap-(--space-3) px-(--space-3)' : props.size === 'sm' ? 'h-8 w-8' : props.size === 'lg' ? 'h-11 w-11' : 'h-10 w-10';
  return (
    <BaseButton
      ref={spot(props.testID, () => (props.disabled ? undefined : props.onPress))}
      onPress={props.onPress}
      onPressDown={props.onPressDown}
      onPressUp={props.onPressUp}
      disabled={props.disabled}
      // it takes no press now: say so before the press
      style={props.disabled ? { cursor: DISABLED } : undefined}
      selected={props.selected}
      accessibilityLabel={props.label}
      testID={props.testID}
      class={`items-center justify-center ${props.inset ? 'rounded-(--radius-xs)' : 'rounded-(--radius-full)'} ${box} ${surface()} disabled:opacity-40`}
      tooltip={tip}
    >
      <View>
        <Icon name={props.icon} size={props.size === 'sm' ? 16 : 20} tone={tone()} />
      </View>
      {words ? (
        <Text
          class={`text-(length:--type-body-medium) ${props.selected || v() === 'filled' ? 'text-primary-foreground' : v() === 'tonal' ? 'text-secondary-foreground' : 'text-foreground'}`}
        >
          {props.label}
        </Text>
      ) : null}
    </BaseButton>
  );
}

/**
 * A row's switch in a column of them (the timeline's visible, solo, lock, sound, 3D, motion blur and parent): a cell as
 * wide as a small icon button, with a 22 px rounded square inset in it, so a column of them never touches above, below
 * or beside. On, the square takes the secondary container and its ink; off, the icon alone in the muted colour. Quieter
 * than a selected IconButton, which a whole column of would read as a solid bar (Vain, 2026-12-17).
 */
export function RowSwitch(props: { icon: IconName; label: string; on?: boolean; onPress?: () => void; testID?: string }) {
  const tip = <Hint>{props.label}</Hint>;
  return (
    <BaseButton
      ref={spot(props.testID, () => props.onPress)}
      onPress={props.onPress}
      selected={props.on}
      accessibilityLabel={props.label}
      testID={props.testID}
      class="h-8 w-8 items-center justify-center"
      tooltip={tip}
    >
      <View
        class={`items-center justify-center rounded-(--radius-sm) ${props.on ? 'bg-secondary-container' : 'hover:bg-surface-container-high'}`}
        style={{ width: 22, height: 22 }}
      >
        <Icon name={props.icon} size={14} tone={props.on ? 'on-secondary-container' : 'muted-foreground'} />
      </View>
    </BaseButton>
  );
}

type Verdict = 'good' | 'bad';
const VERDICT: Record<Verdict, { hover: string; on: string; hoverIcon: Tone; onIcon: Tone }> = {
  good: { hover: 'bg-good', on: 'bg-good-foreground', hoverIcon: 'good-foreground', onIcon: 'good' },
  bad: { hover: 'bg-bad', on: 'bg-bad-foreground', hoverIcon: 'bad-foreground', onIcon: 'bad' },
};
/** Good and bad as the two halves of a split button (Button split's shape: outer corners large-increased, inner ones
 * extra-small, 2 px apart). At rest both are the theme's tonal colour; hovered a half shows its green or red, and the
 * chosen half turns deep green or deep red. A press on the chosen half takes it back. */
export function VerdictSplit(props: {
  value: Verdict | null;
  onChange: (v: Verdict | null) => void;
  labels: Record<Verdict, string>;
  testIDs?: Record<Verdict, string>;
  /** lg: 44 px tall, a finger's (ui/touch.ts); 40 px otherwise. */
  size?: 'lg';
}) {
  const hovered = signal<Verdict | null>(null);
  const half = (v: Verdict, corners: string) => {
    const on = () => props.value === v;
    const press = () => props.onChange(on() ? null : v);
    const look = () => (on() ? VERDICT[v].on : hovered() === v ? VERDICT[v].hover : 'bg-secondary');
    const tone = (): Tone => (on() ? VERDICT[v].onIcon : hovered() === v ? VERDICT[v].hoverIcon : 'secondary-foreground');
    const tip = <Hint>{props.labels[v]}</Hint>;
    return (
      <View onMouseEnter={() => hovered.set(v)} onMouseLeave={() => hovered.set(null)}>
        <BaseButton
          ref={spot(props.testIDs?.[v], () => press)}
          onPress={press}
          selected={on()}
          accessibilityLabel={props.labels[v]}
          testID={props.testIDs?.[v]}
          tooltip={tip}
          class={`${props.size === 'lg' ? 'h-11' : 'h-10'} w-12 items-center justify-center ${corners} ${look()}`}
        >
          <View>
            <Icon name={v === 'good' ? 'thumbs-up' : 'thumbs-down'} size={18} tone={tone()} />
          </View>
        </BaseButton>
      </View>
    );
  };
  return (
    <View class="flex-row items-center gap-(--space-1)">
      {half('good', 'rounded-l-(--radius-lg-increased) rounded-r-(--radius-xs)')}
      {half('bad', 'rounded-l-(--radius-xs) rounded-r-(--radius-lg-increased)')}
    </View>
  );
}

/** A split half's colours: a yes in green, a no in red, or the theme's tonal colour for actions that judge nothing
 * (标记为解决 and 暂不处理). */
const SPLIT: Record<'good' | 'bad' | 'tonal', { fill: string; ink: Tone }> = {
  good: { fill: 'bg-good hover:bg-good/80', ink: 'good-foreground' },
  bad: { fill: 'bg-bad hover:bg-bad/80', ink: 'bad-foreground' },
  tonal: { fill: 'bg-secondary hover:bg-secondary/80', ink: 'secondary-foreground' },
};

/**
 * Two (or one) icon buttons joined into one pill, M3's split button: a yes in green and a no in red that read as one
 * choice. The halves are cut apart by a hair, their outer corners round and their inner ones nearly square.
 */
export function SplitButton(props: { items: { icon: IconName; label: string; tone: 'good' | 'bad' | 'tonal'; onPress: () => void; testID?: string }[] }) {
  const shown = () => props.items;
  return (
    <View class="flex-row items-center gap-(--space-1)">
      {shown().map((it, i) => {
        const first = i === 0,
          last = i === shown().length - 1;
        return (
          <BaseButton
            ref={spot(it.testID, () => it.onPress)}
            onPress={it.onPress}
            accessibilityLabel={it.label}
            testID={it.testID}
            tooltip={<Hint>{it.label}</Hint>}
            class={`h-8 w-9 items-center justify-center ${first ? 'rounded-l-(--radius-full)' : 'rounded-l-(--radius-xs)'} ${last ? 'rounded-r-(--radius-full)' : 'rounded-r-(--radius-xs)'} ${SPLIT[it.tone].fill} active:opacity-80`}
          >
            <View>
              <Icon name={it.icon} size={16} tone={SPLIT[it.tone].ink} />
            </View>
          </BaseButton>
        );
      })}
    </View>
  );
}
