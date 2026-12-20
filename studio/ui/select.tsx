// An M3 menu button: the chosen item's title and a chevron (or just an icon); the list opens as a menu under it.
// Where room is short it shows the chosen item's short title (a model without its maker's name, as Tobs does), and
// `compact` shrinks it to the item's mark alone, its title in a tooltip.
import { safeArea, Scroll, signal, Text, View } from 'nsh';
import { Button as Press, Select, Sheet } from 'nsh/base';
import { BrandIcon, type Brand } from './brand';
import { Icon, type IconName } from './icon';
import { spot } from './spot';
import { Button, ButtonWords, Hint } from './button';
import { phone } from '../features/phone-mode';

/** A choice; a model or a provider carries its maker's mark (`brand`), any other choice may carry an icon or a colour
 * (`swatch`, a colour token's), shown before its title in the list and on the button. `short` is what the button says for it (the list says `title`).
 * `badge`: a small chip at the end of its row in the list (默认, the choice a split button's own half does). */
export type PickerItem = {
  value: string;
  title: string;
  short?: string;
  disabled?: boolean;
  brand?: Brand;
  icon?: IconName;
  swatch?: string;
  badge?: string;
  shortcut?: string;
};

/** An item's badge at the end of its row. */
function Badge(props: { text?: string }) {
  return (
    <If when={props.text}>
      <View class="shrink-0 rounded-(--radius-full) bg-secondary-container px-(--space-2) py-(--space-0)">
        <Text class="text-(length:--type-label-small) leading-(--type-label-small-line) font-medium text-on-secondary-container">{props.text}</Text>
      </View>
    </If>
  );
}

export function Picker(props: {
  items: PickerItem[];
  value: string | null;
  placeholder?: string;
  onChange: (value: string) => void;
  label: string;
  outlined?: boolean;
  grow?: boolean;
  /** Shows only this icon as the button, for a menu of actions rather than a choice. */
  icon?: IconName;
  /** The trailing half of an M3 split button (Button split): filled, its left corners small, a chevron alone. */
  split?: boolean;
  /** No room for words: the chosen item's mark or icon alone, its title in a tooltip. */
  compact?: boolean;
  /** false: no chevron after the title (a button whose mark already says it opens a choice, as the composer's model). */
  chevron?: boolean;
  /** An icon before the title on the button (a menu of actions named by a word, as the library's 导出). */
  lead?: IconName;
  /** The split half's size, matching its Button's (md, 40 px, by default; lg 44 px). */
  size?: 'sm' | 'md' | 'lg';
  /** Which edge of the button the menu lines up with: `end` for a button at the right end of a row, so the menu opens
   * inward instead of past the panel's edge. */
  align?: 'start' | 'end';
  /** A menu of long titles (a service's full model id): wide enough to read them while the button says them short. */
  wide?: boolean;
  testID?: string;
}) {
  // the guide opens nothing: it points at the button and picks the item, as the menu would
  const at = spot(props.testID, undefined, { choose: (v) => props.onChange(v) });
  const chosen = () => props.items.find((i) => i.value === props.value);
  const title = () => chosen()?.short ?? chosen()?.title ?? props.placeholder ?? '';
  const branded = () => props.items.some((i) => i.brand);
  const marked = () => branded() || props.items.some((i) => i.icon || i.swatch);
  const mark = (i?: PickerItem) =>
    i?.swatch ? (
      <View class="h-4 w-4 shrink-0 rounded-(--radius-xs)" style={{ backgroundColor: i.swatch }} />
    ) : i?.icon && !i.brand ? (
      <Icon name={i.icon} size={18} tone="muted-foreground" />
    ) : (
      <BrandIcon brand={i?.brand} size={18} />
    );
  const words = ButtonWords();
  const trigger = props.split ? (
    <View
      ref={at}
      class={`${props.size === 'sm' ? 'h-8 w-8 rounded-r-(--radius-lg)' : props.size === 'lg' ? 'h-11 w-11 rounded-r-(--radius-lg-increased)' : 'h-10 w-10 rounded-r-(--radius-lg-increased)'} items-center justify-center rounded-l-(--radius-xs) bg-primary hover:bg-primary/90`}
    >
      <Icon name="chevron-down" size={props.size === 'sm' ? 16 : 18} tone="primary-foreground" />
    </View>
  ) : props.compact && marked() ? (
    <View ref={at} class="h-9 w-9 items-center justify-center rounded-(--radius-full) hover:bg-accent" tooltip={<Hint>{chosen()?.title ?? props.label}</Hint>}>
      {mark(chosen())}
    </View>
  ) : props.icon ? (
    <View
      ref={at}
      class={
        words
          ? 'h-9 flex-row items-center gap-(--space-3) rounded-(--radius-full) px-(--space-3) hover:bg-accent'
          : 'h-9 w-9 items-center justify-center rounded-(--radius-full) hover:bg-accent'
      }
    >
      <Icon name={props.icon} size={20} tone="muted-foreground" />
      {words ? <Text class="text-(length:--type-body-medium) text-foreground">{props.label}</Text> : null}
    </View>
  ) : (
    <View
      ref={at}
      class={`h-9 min-w-0 shrink flex-row items-center gap-(--space-2) rounded-(--radius-full) ${props.chevron === false ? 'pr-(--space-4)' : 'pr-(--space-3)'} pl-(--space-4) hover:bg-accent ${props.outlined ? 'bg-surface-container-high' : ''} ${props.grow ? 'flex-1' : ''}`}
    >
      {props.lead ? <Icon name={props.lead} size={16} tone="foreground" /> : marked() && chosen() ? mark(chosen()) : null}
      <Text class={`truncate text-(length:--type-body-medium) leading-(--type-body-medium-line) font-medium text-foreground ${props.grow ? 'flex-1' : ''}`}>
        {title()}
      </Text>
      {props.chevron === false ? null : <Icon name="chevron-down" size={16} tone="muted-foreground" />}
    </View>
  );
  const sheetOpen = signal(false);
  return (
    <If
      when={phone()}
      else={
        <Select
          items={props.items}
          value={props.value}
          placeholder={props.placeholder}
          onChange={({ value }) => value != null && props.onChange(value)}
          accessibilityLabel={props.label}
          testID={props.testID}
          align={props.align}
          popupClass={`${props.wide ? 'min-w-96' : props.split ? 'min-w-72' : 'min-w-48'} rounded-(--radius) bg-surface-container-highest p-(--space-2) shadow-lg`}
          renderItem={
            marked() || props.items.some((i) => i.shortcut)
              ? (e) => (
                  <View class="flex-row items-center gap-(--space-3)">
                    {marked() ? mark(props.items[e.index]) : null}
                    <Text class="min-w-0 flex-1 truncate text-(length:--type-body-medium) leading-(--type-body-medium-line) text-foreground group-selected:text-secondary-foreground">
                      {e.title}
                    </Text>
                    <Badge text={props.items[e.index]?.badge} />
                    {props.items[e.index]?.shortcut ? (
                      <Text class="shrink-0 pl-(--space-3) text-(length:--type-label-medium) leading-(--type-label-medium-line) text-muted-foreground">
                        {props.items[e.index]!.shortcut}
                      </Text>
                    ) : null}
                  </View>
                )
              : undefined
          }
          itemClass="group rounded-(--radius-sm) px-(--space-4) py-(--space-3) text-(length:--type-body-medium) leading-(--type-body-medium-line) text-foreground hover:bg-accent focus:bg-accent selected:bg-secondary selected:text-secondary-foreground disabled:opacity-40"
          trigger={trigger}
        />
      }
    >
      <View class={props.grow ? 'min-w-0 flex-1' : undefined}>
        <Press onPress={() => sheetOpen.set(true)} accessibilityLabel={props.label} testID={props.testID}>
          {trigger}
        </Press>
        <Sheet
          open={sheetOpen()}
          onOpenChange={({ open }) => sheetOpen.set(open)}
          side="bottom"
          closeOnSwipe
          closeOnBackdropPress
          closeOnEscape
          grabber
          grabberClass="mx-auto my-(--space-2) h-1 w-9 rounded-(--radius-full) bg-muted-foreground/40"
          accessibilityLabel={props.label}
          backdropClass="absolute inset-0 bg-scrim/40"
          popupClass="w-full rounded-t-(--radius-xl) bg-surface-container-high px-(--space-4) pt-(--space-1)"
          popupStyle={{ paddingBottom: Math.max(safeArea().bottom, 16) }}
        >
          <View class="gap-(--space-2)">
            <Text class="px-(--space-3) py-(--space-2) text-(length:--type-title-medium) leading-(--type-title-medium-line) font-semibold text-foreground">
              {props.label}
            </Text>
            <Scroll class="max-h-96" contentClass="gap-(--space-1)" testID={props.testID ? `${props.testID}-sheet` : undefined}>
              {props.items.map((item) => (
                <Press
                  onPress={() => {
                    if (item.disabled) return;
                    sheetOpen.set(false);
                    props.onChange(item.value);
                  }}
                  disabled={item.disabled}
                  selected={item.value === props.value}
                  accessibilityLabel={item.title}
                  class="group min-h-12 flex-row items-center gap-(--space-3) rounded-(--radius-lg) px-(--space-4) py-(--space-3) active:bg-accent selected:bg-secondary-container disabled:opacity-40"
                  testID={props.testID ? `${props.testID}-item-${item.value}` : undefined}
                >
                  {marked() ? mark(item) : null}
                  <Text class="min-w-0 flex-1 truncate text-(length:--type-body-large) leading-(--type-body-large-line) text-foreground group-selected:font-medium group-selected:text-on-secondary-container">
                    {item.title}
                  </Text>
                  <Badge text={item.badge} />
                  <If when={item.value === props.value}>
                    <Icon name="check" size={18} tone="on-secondary-container" />
                  </If>
                </Press>
              ))}
            </Scroll>
          </View>
        </Sheet>
      </View>
    </If>
  );
}

/** An M3 Expressive split button: the leading half does the chosen thing, the trailing half (a chevron) chooses it. One
 * component for every split button, so they share their shape, size and the 2 px gap between the halves. */
export function SplitButton(props: {
  label: string;
  icon?: IconName;
  onPress: () => void;
  disabled?: boolean;
  size?: 'sm' | 'md' | 'lg';
  items: PickerItem[];
  value: string;
  onChange: (value: string) => void;
  /** What the menu half chooses, for screen readers. */
  menuLabel: string;
  /** Which edge the menu lines up with (`end` by default; `start` for a button at the left of a narrow panel). */
  align?: 'start' | 'end';
  testID?: string;
  menuTestID?: string;
}) {
  return (
    <View class="flex-row items-center gap-(--space-1)">
      <Button split size={props.size} label={props.label} icon={props.icon} onPress={props.onPress} disabled={props.disabled} testID={props.testID} />
      <Picker
        split
        size={props.size}
        align={props.align ?? 'end'}
        items={props.items}
        value={props.value}
        onChange={props.onChange}
        label={props.menuLabel}
        testID={props.menuTestID}
      />
    </View>
  );
}
