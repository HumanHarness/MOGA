// M3 chips: what a message points at (a moment, an example, a mention, a skill), a verdict, a filter. A chip never
// grows past the line it is in: in a wrapping row a long one takes a line of its own, and its label wraps inside it
// (plain wrapping: a line clamp makes the browser measure the label a little narrow, so a chip that fits wraps).
import { computed, Text, View, type JSX } from 'nsh';
import { Button } from 'nsh/base';
import { Icon, type IconName, type Tone } from './icon';
import { LOOK, type Label } from './labels';
import type { ParamLook } from './param-look';
import { VALUE_DRAG } from './cursors';
import { spot } from './spot';
import { Hint } from './button';
import { ColorDots } from './color-dots';
import { scrubbing, type Scrub } from './scrub';
import { t as tr } from 'nsh/i18n';
import { CONTROL_HEIGHT } from './control';

/** raised: neutral on a surface that is itself container-high, such as a floating card. secondary and tertiary: a quiet
 * tint that sets a few chips apart from the rest (the tags a chosen one just brought up). */
type ChipTone = 'neutral' | 'raised' | 'primary' | 'secondary' | 'tertiary' | 'good' | 'bad';
const BOX: Record<ChipTone, string> = {
  neutral: 'bg-surface-container-high',
  raised: 'bg-surface-container-highest',
  primary: 'bg-primary-container',
  secondary: 'bg-secondary-container',
  tertiary: 'bg-tertiary-container',
  good: 'bg-good',
  bad: 'bg-bad',
};
const TEXT: Record<ChipTone, string> = {
  neutral: 'text-foreground',
  raised: 'text-foreground',
  primary: 'text-on-primary-container',
  secondary: 'text-on-secondary-container',
  tertiary: 'text-on-tertiary-container',
  good: 'text-good-foreground',
  bad: 'text-bad-foreground',
};
const ICON: Record<ChipTone, Tone> = {
  neutral: 'muted-foreground',
  raised: 'muted-foreground',
  primary: 'on-primary-container',
  secondary: 'on-secondary-container',
  tertiary: 'on-tertiary-container',
  good: 'good-foreground',
  bad: 'bad-foreground',
};

export function Chip(props: {
  label: string;
  icon?: IconName;
  /** A mark drawn before the label in its own colours instead of an icon (a platform's). */
  mark?: JSX.Element;
  /** A short figure after the label, quieter than it (how many people chose a tag). */
  count?: string;
  /** An element's main colours, as dots after the label (ui/color-dots.tsx); the chip's own colours stay as they are. */
  colors?: readonly string[];
  /** Its press went down and came up (pressed, or dragged off): what it names is outlined while a finger holds it. */
  onPressDown?: () => void;
  onPressUp?: () => void;
  tone?: ChipTone;
  /** The icon's colour on a neutral chip: what it names, in its colour label (ui/labels.ts). */
  ink?: Tone;
  /** An element's chip: in its kind's colour label, as its box on the preview is, the icon by the label's first line;
   * or a value's chip in its own colour (param-look.ts). */
  look?: Label | ParamLook;
  selected?: boolean;
  /** Selected, a chip in a colour label (`look`) takes the label's own colour, solid, instead of a tone: the
   * Marketplace's kind filter, as trymoga.app/market picks one. */
  strong?: boolean;
  /** The tone a selected chip takes: primary by default; secondary on a surface that is itself primary-container (the
   * selection toolbar), as M3's selected filter chip. */
  selectedTone?: ChipTone;
  /** What it names is gone (an element deleted since): muted and struck through, and it cannot be pressed. */
  gone?: boolean;
  onPress?: () => void;
  onRemove?: () => void;
  /** sm: a tag in a line of them (a verdict, a score), its label close to its edges. md: as tall as a field or button
   * beside it (40 px, ui/control.ts), in a row of controls such as the play bar. lg: at least 44 px tall, its ✕ 44 px
   * wide, for a finger (ui/touch.ts). inline: in a line of text (a reply's mentions), no taller than the line, its
   * label in the label role on one line (a long one ends in …; the hint has it whole) and a smaller icon, so the line keeps
   * its height. */
  size?: 'inline' | 'sm' | 'md' | 'lg';
  /** What a chip that shows only an icon and a figure (or only an icon: an empty label) says in words: read out, and
   * shown on hover. */
  hint?: string;
  /** A value the chip holds too (volume): pressed and dragged sideways, the chip sets it, and a tap is a
   * press. The value is the chip's figure (`count`) while it is shown. */
  scrub?: Scrub;
  testID?: string;
}) {
  const tone = (): ChipTone => (props.selected ? (props.selectedTone ?? 'primary') : (props.tone ?? 'neutral'));
  const gap = props.size === 'sm' || props.size === 'inline' ? 'gap-(--space-1)' : 'gap-(--space-2)';
  const look = () => (props.look && !props.selected ? (typeof props.look === 'string' ? LOOK[props.look] : props.look) : undefined);
  /** The label picked, solid (strong). */
  const solid = () => (props.strong && props.selected && typeof props.look === 'string' ? LOOK[props.look] : undefined);
  // an element's chip keeps its icon by the label's first line: the two sit in a block of their own, centred in the chip
  // as one, so a one-line chip is as centred as any other and a long name wraps under the icon's line
  const byFirstLine = () => !!look() && props.size !== 'lg';
  const box = () =>
    `min-w-0 max-w-full flex-row items-center justify-center rounded-(--radius-sm) ${props.size === 'inline' ? 'px-(--space-2)' : props.size === 'sm' ? 'min-h-6 px-(--space-3) py-(--space-1)' : props.size === 'lg' ? 'min-h-11 px-(--space-4) py-(--space-2)' : props.size === 'md' ? `${CONTROL_HEIGHT.md} px-(--space-4)` : 'min-h-7 px-(--space-3) py-(--space-1)'} ${gap} ${solid()?.solid ?? look()?.fill ?? BOX[tone()]} ${props.gone ? 'opacity-40' : ''}`;
  // whether there is an icon, not which: a chip whose icon changes (a sort's direction) keeps its nodes
  const hasIcon = computed(() => !!props.icon);
  // a mark before the label (icon, mark, dots) is as tall as the label's first line and centred in it, so it sits on
  // the label's line whatever size the chip is, and stays by the first line when a long label wraps
  const line = () =>
    props.size === 'sm' || props.size === 'inline'
      ? 'h-(--type-label-medium-line)'
      : props.size === 'md'
        ? 'h-(--type-body-medium-line)'
        : 'h-(--type-body-small-line)';
  const content = (
    <>
      {hasIcon() ? (
        <View class={`${line()} shrink-0 justify-center`}>
          <Icon
            name={props.icon!}
            size={props.size === 'inline' ? 14 : 16}
            tone={solid() ? 'background' : (look()?.onTone ?? (tone() === 'neutral' && props.ink ? props.ink : ICON[tone()]))}
          />
        </View>
      ) : props.mark ? (
        <View class={`${line()} shrink-0 justify-center`}>{props.mark}</View>
      ) : null}
      {props.label ? (
        <Text
          class={`min-w-0 shrink tabular-nums ${props.size === 'inline' ? 'truncate' : ''} ${props.size === 'sm' || props.size === 'inline' ? 'text-(length:--type-label-medium) leading-(--type-label-medium-line)' : props.size === 'md' ? 'text-(length:--type-body-medium) leading-(--type-body-medium-line)' : 'text-(length:--type-body-small) leading-(--type-body-small-line)'} font-medium ${solid() ? 'text-background' : (look()?.on ?? TEXT[tone()])} ${props.gone ? 'line-through' : ''}`}
        >
          {props.label}
        </Text>
      ) : null}
      {props.colors?.length ? (
        // by the label's first line, as the icon is
        <View class={`${line()} shrink-0 justify-center`}>
          <ColorDots colors={props.colors} testID={props.testID ? `${props.testID}-colors` : undefined} />
        </View>
      ) : null}
      {props.count ? (
        <Text class={`shrink-0 text-(length:--type-label-medium) leading-(--type-label-medium-line) tabular-nums ${TEXT[tone()]} opacity-70`}>
          {props.count}
        </Text>
      ) : null}
    </>
  );
  const remove = props.onRemove ? (
    <Button
      onPress={props.onRemove}
      accessibilityLabel={tr('common.remove', { name: props.label })}
      testID={props.testID ? `${props.testID}-remove` : undefined}
      class={`${props.size === 'lg' ? '-my-(--space-2) -mr-(--space-4) h-11 w-11' : 'h-5 w-5'} shrink-0 items-center justify-center rounded-(--radius-full) hover:bg-accent`}
    >
      <View>
        <Icon name="x" size={16} tone={ICON[tone()]} />
      </View>
    </Button>
  ) : null;
  const body = (
    <View class={box()}>
      <View class={`min-w-0 shrink flex-row ${byFirstLine() ? 'items-start' : 'items-center'} ${gap}`}>{content}</View>
      {remove}
    </View>
  );
  // one bubble while it has words, not one each time the chip is read again (button.tsx, IconButton)
  const hinted = computed(() => !!props.hint);
  const tip = computed(() => (hinted() ? <Hint>{props.hint!}</Hint> : undefined));
  // pressed and removed both: the press covers the label, the × beside it is its own button (never one in another)
  if (props.onPress && props.onRemove && !props.scrub)
    return (
      <View ref={spot(props.testID, () => props.onPress)} class={box()}>
        <Button
          onPress={props.onPress}
          onPressDown={props.onPressDown}
          onPressUp={props.onPressUp}
          selected={props.selected}
          testID={props.testID}
          accessibilityLabel={props.hint ?? props.label}
          tooltip={tip()}
          class={`min-w-0 flex-row items-center ${gap} rounded-(--radius-sm) p-(--space-0) active:opacity-80`}
        >
          {content}
        </Button>
        {remove}
      </View>
    );
  if (props.scrub && props.onPress) {
    const drag = scrubbing(
      () => props.scrub!,
      () => props.onPress?.(),
    );
    return (
      <View
        ref={spot(props.testID, () => props.onPress)}
        {...drag.props}
        role="button"
        accessibilityLabel={props.hint ?? props.label}
        accessibilityState={{ selected: !!props.selected }}
        focusable
        onKeyDown={(e) => {
          const by = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
          if (!by) return;
          const s = props.scrub!;
          s.onChange(Math.max(s.min, Math.min(s.max, +(s.value + by * s.step * (e.modifiers.shift ? 10 : 1)).toFixed(6))));
        }}
        testID={props.testID}
        class={`max-w-full min-w-0 rounded-(--radius-sm) select-none ${drag.held() ? 'opacity-80' : ''}`}
        // dragged sideways, its value steps: the sideways arrows
        style={{ cursor: VALUE_DRAG }}
      >
        {body}
      </View>
    );
  }
  return props.onPress && !props.gone ? (
    <Button
      ref={spot(props.testID, () => props.onPress)}
      onPress={props.onPress}
      onPressDown={props.onPressDown}
      onPressUp={props.onPressUp}
      selected={props.selected}
      testID={props.testID}
      accessibilityLabel={props.hint}
      tooltip={tip()}
      class="max-w-full min-w-0 rounded-(--radius-sm) p-(--space-0) active:opacity-80"
    >
      {body}
    </Button>
  ) : (
    <View ref={spot(props.testID)} testID={props.testID} accessibilityLabel={props.hint} tooltip={tip()} class="max-w-full min-w-0">
      {body}
    </View>
  );
}

/** Chips that choose one thing between them (a mode, a look), held together on one tonal block as a button group:
 * one group per choice, so choices sit apart. The chips keep their own on and off. */
export function ChipGroup(props: { children: JSX.Element | JSX.Element[]; testID?: string }) {
  return (
    <View class="flex-row flex-wrap items-center gap-(--space-1) self-start rounded-(--radius) bg-surface-container-high p-(--space-1)" testID={props.testID}>
      {props.children}
    </View>
  );
}
