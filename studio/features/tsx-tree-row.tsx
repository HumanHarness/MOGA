import { focusParam, lookOf, params, type Param } from './params';
import { PARAM_LOOK } from '../ui/param-look';
import { Text, View, type JSX } from 'nsh';
import { TREE_SELECTION } from './preview-branch';
import { t as tr } from 'nsh/i18n';
import { Icon, type IconName, type Tone } from '../ui/icon';
import { Hint, IconButton } from '../ui/button';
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
  countIcon?: IconName;
  hint?: string;
  tools?: JSX.Element;
  ids?: { fold?: string; keys?: string; properties?: string };
  keys?: number;
  only?: boolean;
  onKeys: () => void;
  fold?: () => void;
  properties: boolean;
  toggleProperties: () => void;
  depth: number;
  onPress: (e?: { modifiers?: { shift?: boolean; platform?: boolean; control?: boolean } }) => void;
  testID: string;
}) {
  return (
    <View
      class={`h-10 flex-row items-center pr-(--space-2) ${TREE_SELECTION} ${props.depth ? 'ml-(--space-7) pl-(--space-3)' : ''} ${props.picked ? 'bg-secondary-container' : 'hover:bg-accent'}`}
    >
      <If when={!props.depth}>
        <View class="w-8 h-8 items-center justify-center">
          <If when={props.fold}>
            <IconButton
              icon={props.open ? 'chevron-down' : 'chevron-right'}
              size="sm"
              label={props.title}
              onPress={() => props.fold?.()}
              testID={props.ids?.fold ?? props.testID + '-tree'}
            />
          </If>
        </View>
      </If>
      <View
        role="button"
        focusable
        onPress={props.onPress}
        tooltip={props.hint ? <Hint off={props.picked}>{props.hint}</Hint> : undefined}
        accessibilityLabel={props.hint ?? (props.count ? props.title + ' ' + tr('preview.tsx_nodes', { n: props.count }) : props.title)}
        accessibilityState={{ selected: props.picked }}
        class="h-8 flex-1 min-w-0 flex-row items-center gap-(--space-1) pr-(--space-1)"
        testID={props.testID}
      >
        <Icon name={props.icon} size={14} tone={props.tone ?? 'muted-foreground'} />
        <Text class={`flex-1 truncate ${LABEL} text-foreground`}>{props.title}</Text>
        <If when={props.count}>
          <View
            class="flex-row items-center gap-(--space-1) bg-surface-container-high rounded-(--radius-full) px-(--space-2) py-(--space-1)"
            testID={props.testID + '-count'}
          >
            <Icon name={props.countIcon ?? 'workflow'} size={14} tone="muted-foreground" />
            <Text class={SMALL + ' tabular-nums text-muted-foreground'}>{props.count}</Text>
          </View>
        </If>
      </View>
      {props.tools}
      <If when={props.keys}>
        <View
          role="button"
          focusable
          accessibilityLabel={tr('preview.params_keys', { n: props.keys ?? 0 })}
          accessibilityState={{ selected: !!props.only }}
          testID={props.ids?.keys ?? props.testID + '-keys'}
          onPress={props.onKeys}
          class={
            'h-6 flex-row items-center gap-(--space-1) rounded-(--radius-full) px-(--space-2) ' +
            (props.only ? 'bg-primary-container' : 'bg-surface-container-high hover:bg-accent')
          }
        >
          <Icon name="diamond-filled" size={12} tone="primary" />
          <Text class={SMALL + ' tabular-nums text-foreground'}>{props.keys}</Text>
        </View>
      </If>
      <IconButton
        size="sm"
        inset
        icon="sliders-horizontal"
        label={props.title + ' · ' + tr('panel.properties')}
        selected={props.properties}
        onPress={props.toggleProperties}
        testID={props.ids?.properties ?? props.testID + '-properties'}
      />
    </View>
  );
}

export function PropertyName(props: { x?: Param; label: string; id: string }) {
  const look = () => PARAM_LOOK[lookOf(params()!, props.x!.name)];
  return (
    <View
      role={props.x ? 'button' : undefined}
      focusable={!!props.x}
      onPress={() => {
        if (props.x) focusParam(props.x.name);
      }}
      testID={props.id + '-focus'}
      class="min-w-0 flex-1 flex-row items-center gap-(--space-1)"
    >
      <Text class={'min-w-0 flex-1 truncate ' + SMALL + ' text-foreground'}>{props.label}</Text>
      <If when={props.x?.stops?.length}>
        <Text class={SMALL + ' tabular-nums ' + look().on}>{props.x!.stops!.length}</Text>
      </If>
    </View>
  );
}
