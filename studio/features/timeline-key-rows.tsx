// The rows an opened layer (or a track, for its picked clip: timeline-keys.tsx keyRowOf) shows under it on the timeline
// panel (keyRowsOf), each as its header and its lane: a camera's fold (transform, lens), a text animator's group header
// (timeline-units.tsx), or a value's keyframe row.
import { View } from 'nsh';
import type { TimelineRow } from '../../core/timeline-edit-rpc.ts';
import { CameraFold, KEY_ROW, KeyHeader, KeyLane, keyRowOf, keyRowsOf } from './timeline-keys';
import type { LaneSlot } from './key-pick';
import { TimelineUnitsHeader, UnitsLane } from './timeline-units';
import { isUnitsHead } from './unit-rows';

type KeyRow = ReturnType<typeof keyRowsOf>[number];

function KeyRowHead(props: { row: TimelineRow & { depth?: number }; k: KeyRow }) {
  const k = props.k;
  return typeof k === 'string' ? (
    <CameraFold row={props.row} group={k} />
  ) : isUnitsHead(k) ? (
    <TimelineUnitsHeader row={props.row} />
  ) : (
    <KeyHeader row={props.row} param={k} />
  );
}

function KeyRowLane(props: { row: TimelineRow; k: KeyRow; x: (t: number) => number; per: () => number; lanes: () => readonly LaneSlot[] }) {
  const k = props.k;
  if (typeof k === 'string') return <View style={{ height: KEY_ROW }} />;
  if (isUnitsHead(k)) return <UnitsLane row={props.row} x={props.x} per={props.per} />;
  return <KeyLane row={props.row} param={k} x={props.x} per={props.per} lanes={props.lanes} />;
}

/** An opened layer's rows' headers, top first. */
export function KeyRowHeads(props: { row: TimelineRow & { depth?: number } }) {
  return (
    <>
      {keyRowsOf(props.row).map((k) => (
        <KeyRowHead row={keyRowOf(props.row)!} k={k} />
      ))}
    </>
  );
}

/** An opened layer's rows' lanes, top first. */
export function KeyRowLanes(props: { row: TimelineRow; x: (t: number) => number; per: () => number; lanes: () => readonly LaneSlot[] }) {
  return (
    <>
      {keyRowsOf(props.row).map((k) => (
        <KeyRowLane row={keyRowOf(props.row)!} k={k} x={props.x} per={props.per} lanes={props.lanes} />
      ))}
    </>
  );
}
