// M3 secondary tabs on nsh/base Tabs: a label (and icon) per section, an indicator under the selected one.
import { Text, View, type JSX } from 'nsh';
import { Tab, Tabs as BaseTabs } from 'nsh/base';
import { Icon, type IconName } from './icon';
import { spot } from './spot';
import { Hint } from './button';
import { CONTROL_HEIGHT, type ControlSize } from './control';

export function Tabs<T extends string>(props: { value: T; items: { value: T; label: string; icon?: IconName }[]; onChange: (v: T) => void }) {
  return (
    <BaseTabs class="flex-1 flex-row" indicatorClass="bottom-0 h-0.5 rounded-(--radius-full) bg-primary">
      {props.items.map((it) => (
        <Tab
          selected={props.value === it.value}
          onPress={() => props.onChange(it.value)}
          accessibilityLabel={it.label}
          class="group flex-1 h-(--panel-header) flex-row items-center justify-center gap-(--space-3) hover:bg-accent"
        >
          {it.icon ? (
            <View>
              <Icon name={it.icon} size={18} tone={props.value === it.value ? 'primary' : 'muted-foreground'} />
            </View>
          ) : null}
          <Text class="text-(length:--type-body-medium) leading-(--type-body-medium-line) font-medium text-muted-foreground group-selected:text-primary">
            {it.label}
          </Text>
        </Tab>
      ))}
    </BaseTabs>
  );
}

/** M3 segmented buttons, for a filter or a mode inside a pane. */
/** testID: each segment is `<testID>-<value>` (default `segment`), so two in one view stay apart, and the bar is
 * `<testID>-bar`. An item with an icon shows the icon alone (a panel header's view switch), its label said on hover and
 * to screen readers. `size` is the shared control height (small by default): `lg` stands beside a large field. */
export function Segmented<T extends string>(props: {
  value: T;
  items: { value: T; label: string; icon?: IconName }[];
  onChange: (v: T) => void;
  size?: ControlSize;
  compact?: boolean;
  children?: JSX.Element;
  testID?: string;
}) {
  const large = () => props.size === 'lg';
  return (
    <View
      class={`${CONTROL_HEIGHT[props.size ?? 'sm']} flex-row gap-(--space-1) self-start rounded-(--radius-full) bg-surface-container-high p-(--space-1)`}
      testID={props.testID && `${props.testID}-bar`}
    >
      {props.items.map((it) => (
        <Tab
          ref={spot(props.testID && `${props.testID}-${it.value}`, () => () => props.onChange(it.value))}
          selected={props.value === it.value}
          onPress={() => props.onChange(it.value)}
          accessibilityLabel={it.label}
          testID={`${props.testID ?? 'segment'}-${it.value}`}
          tooltip={it.icon ? <Hint>{it.label}</Hint> : undefined}
          class={`group items-center justify-center rounded-(--radius-full) ${it.icon && !large() ? (props.compact ? 'px-(--space-2)' : 'px-(--space-3)') : 'px-(--space-4)'} hover:bg-surface-container-highest selected:bg-secondary-container`}
        >
          {it.icon ? (
            <View>
              <Icon name={it.icon} size={large() ? 20 : 16} tone={props.value === it.value ? 'on-secondary-container' : 'muted-foreground'} />
            </View>
          ) : (
            <Text class="text-(length:--type-body-small) leading-(--type-body-small-line) font-medium text-foreground group-selected:text-on-secondary-container">
              {it.label}
            </Text>
          )}
        </Tab>
      ))}
      {props.children}
    </View>
  );
}
