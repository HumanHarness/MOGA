// An M3 menu button: the chosen item's title and a chevron (or just an icon); the list opens as a menu under it.
import { Text, View } from 'nsh';
import { Select } from 'nsh/base';
import { BrandIcon, type Brand } from './brand';
import { Icon, type IconName } from './icon';
import { spot } from './spot';

/** A choice; a model or a provider carries its maker's mark (`brand`), shown before its title in the list and on the button. */
export type PickerItem = { value: string; title: string; disabled?: boolean; brand?: Brand };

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
  /** The split half's size, matching its Button's (md, 40 px, by default). */
  size?: 'sm' | 'md';
  testID?: string;
}) {
  // the guide opens nothing: it points at the button and picks the item, as the menu would
  const at = spot(props.testID, undefined, { choose: (v) => props.onChange(v) });
  const chosen = () => props.items.find((i) => i.value === props.value);
  const title = () => chosen()?.title ?? props.placeholder ?? '';
  const branded = () => props.items.some((i) => i.brand);
  return (
    <Select
      items={props.items}
      value={props.value}
      placeholder={props.placeholder}
      onChange={({ value }) => value && props.onChange(value)}
      accessibilityLabel={props.label}
      testID={props.testID}
      popupClass={`${props.split ? 'min-w-72' : 'min-w-48'} rounded-(--radius) bg-surface-container-highest p-(--space-2) shadow-lg`}
      renderItem={
        branded()
          ? (e) => (
              <View class="flex-row items-center gap-(--space-3)">
                <BrandIcon brand={props.items[e.index]?.brand} size={18} />
                <Text class="text-(length:--type-body-medium) leading-(--type-body-medium-line) text-foreground group-selected:text-secondary-foreground">
                  {e.title}
                </Text>
              </View>
            )
          : undefined
      }
      itemClass="group rounded-(--radius-sm) px-(--space-4) py-(--space-3) text-(length:--type-body-medium) leading-(--type-body-medium-line) text-foreground hover:bg-accent focus:bg-accent selected:bg-secondary selected:text-secondary-foreground disabled:opacity-40"
      trigger={
        props.split ? (
          <View
            ref={at}
            class={`${props.size === 'sm' ? 'h-8 w-8 rounded-r-(--radius-lg)' : 'h-10 w-10 rounded-r-(--radius-lg-increased)'} items-center justify-center rounded-l-(--radius-xs) bg-primary hover:bg-primary/90`}
          >
            <Icon name="chevron-down" size={props.size === 'sm' ? 16 : 18} tone="primary-foreground" />
          </View>
        ) : props.icon ? (
          <View ref={at} class="h-9 w-9 items-center justify-center rounded-(--radius-full) hover:bg-accent">
            <Icon name={props.icon} size={20} tone="muted-foreground" />
          </View>
        ) : (
          <View
            ref={at}
            class={`h-9 min-w-0 shrink flex-row items-center gap-(--space-2) rounded-(--radius-full) pr-(--space-3) pl-(--space-4) hover:bg-accent ${props.outlined ? 'bg-surface-container-high' : ''} ${props.grow ? 'flex-1' : ''}`}
          >
            {branded() && chosen() ? <BrandIcon brand={chosen()!.brand} size={18} /> : null}
            <Text
              class={`truncate text-(length:--type-body-medium) leading-(--type-body-medium-line) font-medium text-foreground ${props.grow ? 'flex-1' : ''}`}
            >
              {title()}
            </Text>
            <Icon name="chevron-down" size={16} tone="muted-foreground" />
          </View>
        )
      }
    />
  );
}
