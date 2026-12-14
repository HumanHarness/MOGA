// The switch between the two layouts of the parameter panel (docs/decisions/nodes.md TB14, issue 1244): A, the rows
// under the preview's tabs (tsx-nodes.tsx), the default; B, the properties panel, a column of its own at the right
// (tsx-props.tsx). Kept on this device (`moga.tabs`, tab-layout.ts).
// The properties panel is also where the node graph is (issue 1394): one panel, one switch on the rail, with two states
// switched in its header, the rows (属性) and the graph (节点图); the state is kept with the layout.
import { t as tr } from 'nsh/i18n';
import { hide, isShown, open, place } from '../panels';
import { IconButton } from '../ui/button';
import { Segmented } from '../ui/tabs';
import { propsLayout, propsView, setTabs, type PropsView } from './tab-layout';

/** The properties panel's id. */
export const PROPERTIES = 'properties';

/** Layout A (the rows under the preview's tabs) or B (the properties panel, a column at the right). Back to A, the
 * panel closes while it shows the rows; showing the node graph, it stays. */
export function setPropsLayout(l: 'A' | 'B') {
  setTabs(l === 'B' ? { props: l, view: 'props' } : { props: l });
  if (l === 'B') {
    if (isShown(PROPERTIES)) open(PROPERTIES);
    else place(PROPERTIES, { edge: 'right' });
  } else if (propsView() === 'props') hide(PROPERTIES);
}

/** The rows are in the properties panel (layout B, the panel open on its 属性 state), not under the preview's tabs. */
export const propsInPanel = () => propsLayout() === 'B' && propsView() === 'props' && isShown(PROPERTIES);

/** Shows the properties panel in state `v`: the rows or the node graph. */
export function showPropsView(v: PropsView) {
  setTabs({ view: v });
  open(PROPERTIES);
}

/** The properties panel's header: its two states, the rows and the node graph. */
export function PropsViewSwitch() {
  return (
    <Segmented
      value={propsView()}
      onChange={(v: PropsView) => setTabs({ view: v })}
      testID="props-view"
      items={[
        { value: 'props' as const, label: tr('panel.properties') },
        { value: 'graph' as const, label: tr('panel.graph') },
      ]}
    />
  );
}

/** The switch between the two layouts: where the rows are now, pressed, they go to the other place. */
export function PropsSwitch() {
  const b = () => propsLayout() === 'B';
  return (
    <IconButton
      size="sm"
      icon={b() ? 'panel-left' : 'panel-right'}
      label={tr(b() ? 'graph.props_to_a' : 'graph.props_to_b')}
      onPress={() => setPropsLayout(b() ? 'A' : 'B')}
      testID={b() ? 'tsx-props-to-a' : 'tsx-props-to-b'}
    />
  );
}
