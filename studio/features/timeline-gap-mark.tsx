// The picked gap drawn on its lane (timeline-gaps.ts): shaded while it is still a gap there and nothing else is picked,
// with a name that says Delete closes it.
import { View } from 'nsh';
import { t as tr } from 'nsh/i18n';
import type { TimelineRow } from '../../core/timeline-edit-rpc.ts';
import { selection } from '../store';
import { gapAt, pickedGap } from './timeline-gaps';

export function GapMark(props: { row: TimelineRow; x: (t: number) => number }) {
  const here = () => {
    const g = pickedGap();
    if (!g || g.track !== props.row.id || selection()) return null;
    const now = gapAt(props.row.clips, (g.from + g.to) / 2);
    return now && now.from === g.from && now.to === g.to ? g : null;
  };
  const from = () => here()?.from ?? 0;
  const to = () => here()?.to ?? 0;
  return (
    <If when={here()}>
      <View
        class="absolute top-0 bottom-0 rounded-(--radius-xs) bg-tertiary/30"
        style={{ left: props.x(from()), width: props.x(to()) - props.x(from()), pointerEvents: 'none' }}
        accessibilityLabel={tr('timeline.gap_picked', { from: from().toFixed(2), to: to().toFixed(2) })}
        testID={`timeline-gap-${props.row.id}`}
      />
    </If>
  );
}
