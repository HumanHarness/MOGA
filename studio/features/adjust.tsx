// Fold or reopen the selected element’s values under its row.
import { t as tr } from 'nsh/i18n';
import { IconButton } from '../ui/button';
import { adjustable, adjusted, foldedAdjustment } from './adjusted';

/** 调整 on the selection toolbar: the element picked, its values and keyframes shown, or not. */
export function AdjustToggle(props: { size: 'sm' | 'lg' }) {
  return (
    <If when={adjustable()}>
      <IconButton
        icon="sliders-horizontal"
        label={tr('preview.adjust')}
        size={props.size}
        selected={!!adjusted()}
        onPress={() => foldedAdjustment.set(adjusted() ? adjustable() : null)}
        testID="toolbar-adjust"
      />
    </If>
  );
}
