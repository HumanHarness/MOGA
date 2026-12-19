// A layer shows a quick-add for its picture's effects on its row in the tab column (docs/decisions/graph-view.md, node
// search), for a person who does not open the graph: it opens the palette on its 效果 chip, where every preset ready to
// add is searched by its name and what it does (palette-effects.ts), and Enter adds the one chosen to this layer. One
// add, the same as the node search's (graph-search.tsx addKind): the effect goes at the end of the chain before Output
// and is picked, so its values open where it is.
import { t as tr } from 'nsh/i18n';
import type { TsxEl } from '../../core/tsx-tree.ts';
import { RowSwitch } from '../ui/button';
import { openPaletteOn } from './palette';
import { effectFor } from './palette-effects';

export function LayerEffectAdd(props: { layer: TsxEl }) {
  const open = () => {
    effectFor.set(props.layer.id);
    openPaletteOn(['effect']);
  };
  return <RowSwitch icon="wand-sparkles" label={tr('graph.effect_add')} onPress={open} testID={`layer-effect-add-${props.layer.id}`} />;
}
