// The properties panel (issue 1394): one panel with two states, switched in its header (tsx-props-switch.tsx
// PropsViewSwitch) and kept on this device (`moga.tabs`, tab-layout.ts): the rows (属性) and the node graph (节点图,
// graph-view.tsx). Both stay mounted once shown, so switching back to the graph does not build its nodes again.
// The rows are layout B of the parameter panel (docs/decisions/nodes.md TB14, issue 1244): a column of their own with
// the same rows as the preview's tab column has in layout A (tsx-nodes.tsx: the layers, their nodes, their values, and
// the header of several layers picked). A is the default. Switched to B, the panel opens as a column at the right on
// its 属性 state and the tab column keeps only its tabs; switched back, the panel closes (unless it shows the graph) and
// the rows are under the tabs again.
import { computed, Text, View } from 'nsh';
import { t as tr } from 'nsh/i18n';
import { GraphPane } from './graph-view';
import { propsLayout, propsView } from './tab-layout';
import { PropsSwitch } from './tsx-props-switch';
import { TsxRows } from './tsx-nodes';

const SMALL = 'text-(length:--type-body-small) leading-(--type-body-small-line)';

/** The rows: in layout B, the rows; in A, where they are and the switch that brings them here. */
function Rows() {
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

/** The properties panel: its rows or its node graph, each made the first time it shows and kept after. */
export function PropsPane() {
  let rows = false;
  let graph = false;
  const madeRows = computed(() => (rows ||= propsView() === 'props'));
  const madeGraph = computed(() => (graph ||= propsView() === 'graph'));
  return (
    <View class="min-h-0 flex-1">
      <If when={madeRows()}>
        <View class="min-h-0 flex-1" style={{ display: propsView() === 'props' ? 'flex' : 'none' }}>
          <Rows />
        </View>
      </If>
      <If when={madeGraph()}>
        <View class="min-h-0 flex-1" style={{ display: propsView() === 'graph' ? 'flex' : 'none' }}>
          <GraphPane />
        </View>
      </If>
    </View>
  );
}
