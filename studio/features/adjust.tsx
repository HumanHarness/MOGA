// 调整: an element of the composition in front, its values and keyframes tuned there rather than in a tab of its own
// (only a composition opens: feedback.ts opensLayer). The selection toolbar's 调整 turns it on for the composition, for
// the element picked alone (adjusted.ts); its values then open under its row in the element list (param-rows.tsx
// ElementValues), and its chips and keyframes over the play bar (param-chips.tsx, param-keys.tsx), as an element's own
// tab showed them: the composition, then the element, then a value (its chip), then a keyframe (its diamond, then its
// popover) ([decision](docs/decisions/studio.md#adjust-in-composition)).
import { t as tr } from 'nsh/i18n';
import { IconButton } from '../ui/button';
import { adjustable, adjusted, adjusting } from './adjusted';

/** 调整 on the selection toolbar: the element picked, its values and keyframes shown, or not. */
export function AdjustToggle(props: { size: 'sm' | 'lg' }) {
  return (
    <If when={adjustable()}>
      <IconButton
        icon="sliders-horizontal"
        label={tr('preview.adjust')}
        size={props.size}
        selected={!!adjusted()}
        onPress={() => adjusting.set(adjusted() ? null : adjustable()!.composition)}
        testID="toolbar-adjust"
      />
    </If>
  );
}
