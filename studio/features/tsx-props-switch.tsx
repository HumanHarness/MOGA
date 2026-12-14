// The switch between the two layouts of the parameter panel (docs/decisions/nodes.md TB14, issue 1244): A, the rows
// under the preview's tabs (tsx-nodes.tsx), the default; B, the properties panel, a column of its own at the right
// (tsx-props.tsx). Kept on this device (`moga.tabs`, tab-layout.ts).
import { t as tr } from 'nsh/i18n';
import { hide, isShown, open, place } from '../panels';
import { IconButton } from '../ui/button';
import { propsLayout, setTabs } from './tab-layout';

/** The properties panel's id. */
export const PROPERTIES = 'properties';

/** Layout A (the rows under the preview's tabs) or B (the properties panel, a column at the right). */
export function setPropsLayout(l: 'A' | 'B') {
  setTabs({ props: l });
  if (l === 'B') {
    if (isShown(PROPERTIES)) open(PROPERTIES);
    else place(PROPERTIES, { edge: 'right' });
  } else hide(PROPERTIES);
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
