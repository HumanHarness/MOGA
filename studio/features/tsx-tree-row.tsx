import { Text, View } from 'nsh';
import { t as tr } from 'nsh/i18n';
import { Icon, type IconName, type Tone } from '../ui/icon';
import { IconButton } from '../ui/button';
import { inColumn } from './tsx-props-switch';
const LABEL = 'text-(length:--type-label-medium) leading-(--type-label-medium-line)';
const SMALL = 'text-(length:--type-body-small) leading-(--type-body-small-line)';
export function Row(props: {
  /** The kind's icon and colour, as its box in the graph has them (node-look.ts). */
  icon: IconName;
  tone?: Tone;
  open: boolean;
  picked: boolean;
  title: string;
  count?: number;
  fold?: () => void;
  properties: boolean;
  toggleProperties: () => void;
  depth: number;
  onPress: (e?: { modifiers?: { shift?: boolean; platform?: boolean; control?: boolean } }) => void;
  testID: string;
}) {
  return (
    <View
      class={`h-8 flex-row items-center rounded-(--radius-full) ${props.picked ? 'bg-secondary-container' : 'hover:bg-accent'} ${props.depth ? 'ml-(--space-4)' : ''}`}
    >
      <If when={props.fold}>
        <IconButton
          icon={props.open ? 'chevron-down' : 'chevron-right'}
          size="sm"
          label={props.title}
          onPress={() => props.fold?.()}
          testID={props.testID + '-tree'}
        />
      </If>
      <View
        role="button"
        focusable
        onPress={props.onPress}
        accessibilityLabel={props.count ? props.title + ' ' + tr('preview.tsx_nodes', { n: props.count }) : props.title}
        accessibilityState={{ selected: props.picked }}
        class="h-8 flex-1 min-w-0 flex-row items-center gap-(--space-2) px-(--space-2)"
        testID={props.testID}
      >
        <Icon name={props.icon} size={14} tone={props.tone ?? 'muted-foreground'} />
        <Text class={`flex-1 truncate ${LABEL} text-foreground`}>{props.title}</Text>
        <If when={props.count}>
          <View
            class="flex-row items-center gap-(--space-1) bg-surface-container-high rounded-(--radius-full) px-(--space-2) py-(--space-1)"
            testID={props.testID + '-count'}
          >
            <Icon name="workflow" size={14} tone="muted-foreground" />
            <Text class={SMALL + ' tabular-nums text-muted-foreground'}>{props.count}</Text>
          </View>
        </If>
      </View>
      <If when={inColumn() === 'inline'}>
        <IconButton
          size="sm"
          icon="sliders-horizontal"
          label={props.title + ' · ' + tr('panel.properties')}
          selected={props.properties}
          onPress={props.toggleProperties}
          testID={props.testID + '-properties'}
        />
      </If>
    </View>
  );
}
