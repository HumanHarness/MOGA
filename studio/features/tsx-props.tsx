// Layout B of the parameter panel (docs/decisions/nodes.md TB14, issue 1244): the properties panel, a column of its own
// with the same rows as the preview's tab column has in layout A (tsx-nodes.tsx: the layers, their nodes, their
// values, and the header of several layers picked). Which layout is on is kept on this device (`moga.tabs`,
// tab-layout.ts); A is the default. Switched to B, the panel opens as a column at the right and the tab column keeps
// only its tabs; switched back, the panel closes and the rows are under the tabs again.
import { Text, View } from 'nsh';
import { t as tr } from 'nsh/i18n';
import { propsLayout } from './tab-layout';
import { PropsSwitch } from './tsx-props-switch';
import { TsxRows } from './tsx-nodes';

const SMALL = 'text-(length:--type-body-small) leading-(--type-body-small-line)';

/** The properties panel: in layout B, the rows; in A, where they are and the switch that brings them here. */
export function PropsPane() {
  return (
    <If
      when={propsLayout() === 'B'}
      else={
        <View class="flex-1 items-center justify-center gap-(--space-3) p-(--space-6)" testID="tsx-props-in-column">
          <Text class={`${SMALL} text-center text-muted-foreground`}>{tr('graph.props_in_column')}</Text>
          <PropsSwitch />
        </View>
      }
    >
      <View class="min-h-0 flex-1 pt-(--space-2)" testID="tsx-props">
        <TsxRows />
      </View>
    </If>
  );
}
