// A layer shows a quick-add for its picture's effects on its row in the tab column (docs/decisions/graph-view.md, node
// search): blur, glow, shadow and grade, each saying what it does, for a person who does not open the graph. One add,
// the same as the node search's (graph-search.tsx addKind): the effect goes at the end of the chain before Output and
// is picked, so its values open where it is.
import { t as tr } from 'nsh/i18n';
import type { TsxEl } from '../../core/tsx-tree.ts';
import { RowSwitch } from '../ui/button';
import { menuOpener, RightMenu } from '../ui/menu';
import { FIND_EFFECTS } from './graph-find';
import { addKind, KIND_WORDS } from './graph-search';
import { nodeIcon } from './node-look';

export function LayerEffectAdd(props: { layer: TsxEl }) {
  const opener = menuOpener();
  const items = () =>
    FIND_EFFECTS.map((tag) => ({
      label: KIND_WORDS[tag]?.() ?? tag,
      icon: nodeIcon({ tag, attrs: {} }),
      testID: `menu-layer-effect-${props.layer.id}-${tag}`,
      onSelect: () => void addKind(props.layer, tag, [], null),
    }));
  return (
    <RightMenu class="" items={items} opener={opener}>
      <RowSwitch icon="wand-sparkles" label={tr('graph.effect_add')} onPress={opener.hold} testID={`layer-effect-add-${props.layer.id}`} />
    </RightMenu>
  );
}
