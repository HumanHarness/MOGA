// A row's lane as the timeline panel draws it apart from the next (#1814): a quiet track of its own, ROW_GAP from its
// neighbours, and on a group's bar (a folder of rows, docs/decisions/tsx-expressions.md#layers-and-nodes) its members'
// spans as thin stripes in their colours, the same open or folded.
import { View } from 'nsh';
import type { TimelineRow } from '../../core/timeline-edit-rpc.ts';
import { rows } from './timeline-rows';
import { isFolder, lookOfRow } from './timeline-looks';

/** The space between two rows, taken out of each row's height: half above, half below. */
export const ROW_GAP = 4;
/** How tall a folder's member stripe is, and how far above its bar's foot. */
const STRIPE = 3;
const STRIPE_FOOT = 2;

/** A row's own track behind its clips, so rows read apart. */
export function LaneTrack() {
  return (
    <View
      class="absolute right-0 left-0 rounded-(--radius-xs) bg-surface-container/60"
      style={{ top: ROW_GAP / 2, bottom: ROW_GAP / 2, pointerEvents: 'none' }}
    />
  );
}

/** A folder's members along its bar, every row under it however deep (a group inside it shows through its own
 * members), each where it is on the composition's clock, in its colour. `from` is where the bar starts. */
export function FolderStripes(props: { folder: TimelineRow; x: (t: number) => number; from: number }) {
  const members = () =>
    (rows()?.rows ?? [])
      .filter((r) => r.id.startsWith(`${props.folder.id}/`) && !isFolder(r))
      .flatMap((r) => r.clips.map((c) => ({ id: r.id, start: c.start, end: c.end, look: lookOfRow(r) })));
  return (
    <>
      {members().map((m) => (
        <View
          class={`absolute rounded-(--radius-full) ${m.look.solid}`}
          style={{
            bottom: STRIPE_FOOT,
            height: STRIPE,
            left: props.x(m.start) - props.x(props.from),
            width: Math.max(2, props.x(m.end) - props.x(m.start)),
            pointerEvents: 'none',
          }}
          testID={`timeline-folder-stripe-${m.id}`}
        />
      ))}
    </>
  );
}
