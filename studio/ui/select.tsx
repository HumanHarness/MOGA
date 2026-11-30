// An M3 menu button: the chosen item's title and a chevron (or just an icon); the list opens as a menu under it.
import { Text, View } from 'nsh';
import { Select } from 'nsh/base';
import { Icon, type IconName } from './icon';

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
  const title = () => props.items.find((i) => i.value === props.value)?.title ?? props.placeholder ?? '';
  return (
    <Select
      items={props.items}
      value={props.value}
      placeholder={props.placeholder}
      onChange={({ value }) => value && props.onChange(value)}
      accessibilityLabel={props.label}
      testID={props.testID}
      popupClass="min-w-48 rounded-(--radius) bg-surface-container p-1 shadow-lg"
      itemClass="rounded-(--radius-sm) px-3 py-2 text-sm text-foreground hover:bg-accent focus:bg-accent selected:bg-secondary selected:text-secondary-foreground disabled:opacity-40"
      trigger={
        props.icon ? (
          <View class="h-9 w-9 items-center justify-center rounded-(--radius-full) hover:bg-accent">
            <Icon name={props.icon} size={20} tone="muted-foreground" />
          </View>
        ) : (
          <View
            class={`h-9 flex-row items-center gap-1.5 rounded-(--radius-full) pr-2 pl-3.5 hover:bg-accent ${props.outlined ? 'bg-surface-container-high' : ''} ${props.grow ? 'flex-1' : ''}`}
          >
            <Text class={`truncate text-sm font-medium text-foreground ${props.grow ? 'flex-1' : ''}`}>{title()}</Text>
            <Icon name="chevron-down" size={16} tone="muted-foreground" />
          </View>
        )
      }
    />
  );
}
