// A nested composition's whole length on its lane, palest, behind the part its clip shows: a composition of 10 s that
// shows 4–6 s is drawn solid from 4 to 6 and pale over the rest (docs/decisions/timeline.md#clips).
import { View } from 'nsh';
import type { RowClip, TimelineRow } from '../../core/timeline-edit-rpc.ts';
import type { Look } from '../ui/labels';
import { moveDraft } from './held-timing';
import { ROW_GAP } from './timeline-folder';

export function SourceSpans(props: { row: TimelineRow; x: (t: number) => number; look: (c: RowClip) => Look }) {
  return (
    <>
      {props.row.clips.map((c) => {
        const s = c.source;
        // moved with its clip while dragged
        const by = () => {
          const m = moveDraft();
          return m?.element === c.element || m?.members?.includes(c.element) ? m.by : 0;
        };
        return s ? (
          <View
            class={`absolute rounded-(--radius-xs) ${props.look(c).pale}`}
            style={{ top: ROW_GAP / 2, bottom: ROW_GAP / 2, left: props.x(s.start + by()), width: props.x(s.end) - props.x(s.start), pointerEvents: 'none' }}
            testID={`timeline-source-${c.element}`}
          />
        ) : null;
      })}
    </>
  );
}
