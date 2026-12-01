// An M3 menu button: the chosen item's title and a chevron (or just an icon); the list opens as a menu under it.
import { Text, View } from 'nsh';
import { Select } from 'nsh/base';
import { Icon, type IconName } from './icon';
import { spot } from './spot';

export type PickerItem = { value: string; title: string; disabled?: boolean };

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
  testID?: string;
}) {
  // the guide opens nothing: it points at the button and picks the item, as the menu would
  const at = spot(props.testID, undefined, { choose: (v) => props.onChange(v) });
  const title = () => props.items.find((i) => i.value === props.value)?.title ?? props.placeholder ?? '';
  return (
    <Select
      items={props.items}
      value={props.value}
      placeholder={props.placeholder}
      onChange={({ value }) => value && props.onChange(value)}
      accessibilityLabel={props.label}
      testID={props.testID}
      popupClass="min-w-48 rounded-(--radius) bg-surface-container p-(--space-2) shadow-lg"
      itemClass="rounded-(--radius-sm) px-(--space-4) py-(--space-3) text-(length:--type-body-medium) leading-(--type-body-medium-line) text-foreground hover:bg-accent focus:bg-accent selected:bg-secondary selected:text-secondary-foreground disabled:opacity-40"
      trigger={
        props.icon ? (
          <View ref={at} class="h-9 w-9 items-center justify-center rounded-(--radius-full) hover:bg-accent">
            <Icon name={props.icon} size={20} tone="muted-foreground" />
          </View>
        ) : (
          <View
            ref={at}
            class={`h-9 flex-row items-center gap-(--space-2) rounded-(--radius-full) pr-(--space-3) pl-(--space-4) hover:bg-accent ${props.outlined ? 'bg-surface-container-high' : ''} ${props.grow ? 'flex-1' : ''}`}
          >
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
