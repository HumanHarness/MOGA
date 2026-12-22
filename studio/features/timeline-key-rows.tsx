// The rows an opened layer (or a track, for its picked clip: timeline-keys.tsx keyRowOf) shows under it on the timeline
// panel (keyItemsOf), each as its header and its lane: a camera's fold (transform, lens), a node's group header (a
// track's clip's nodes, NodeFold), a text animator's group header (timeline-units.tsx), or a value's keyframe row.
import { Text, View } from 'nsh';
import { Button as Press } from 'nsh/base';
import type { TimelineRow } from '../../core/timeline-edit-rpc.ts';
import { CameraFold, KEY_ROW, KeyHeader, keyItemsOf, KeyLane, nodeShown, nodesOpen, type KeyItem } from './timeline-keys';
import { opened } from './timeline-rows';
import { Icon } from '../ui/icon';
import { nodeIcon } from './node-look';
import type { LaneSlot } from './key-pick';
import { TimelineUnitsHeader, UnitsLane } from './timeline-units';
import { isUnitsHead } from './unit-rows';

type KeyRow = KeyItem['k'];

function KeyRowHead(props: { row: TimelineRow & { depth?: number }; k: KeyRow; track: string }) {
  const k = props.k;
  return k === 'node' ? (
    <NodeFold row={props.row} track={props.track} />
  ) : typeof k === 'string' ? (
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

/** A node written inside a track's clip: its icon and name, pressed to show or hide its values. */
function NodeFold(props: { row: TimelineRow; track: string }) {
  const id = props.row.id;
  const open = () => nodeShown(id, opened()[props.track] ?? 'all');
  const tag = props.row.tsx?.tag ?? props.row.layer?.type ?? '';
  return (
    <Press
      class="flex-row items-center gap-(--space-2) pl-(--space-6) hover:bg-accent"
      style={{ height: KEY_ROW }}
      onPress={() => nodesOpen.set({ ...nodesOpen(), [id]: !open() })}
      testID={`timeline-node-${id}`}
    >
      <Icon name={open() ? 'chevron-down' : 'chevron-right'} size={14} tone="muted-foreground" />
      <Icon name={nodeIcon({ tag, attrs: {} })} size={14} tone="muted-foreground" />
      <Text class="text-(length:--type-label-medium) font-semibold text-foreground">{props.row.label}</Text>
    </Press>
  );
}

/** An opened row's rows' headers, top first. */
export function KeyRowHeads(props: { row: TimelineRow & { depth?: number } }) {
  return (
    <>
      {keyItemsOf(props.row).map((x) => (
        <KeyRowHead row={x.row} k={x.k} track={props.row.id} />
      ))}
    </>
  );
}

/** An opened row's rows' lanes, top first. */
export function KeyRowLanes(props: { row: TimelineRow; x: (t: number) => number; per: () => number; lanes: () => readonly LaneSlot[] }) {
  return (
    <>
      {keyItemsOf(props.row).map((x) => (
        <KeyRowLane row={x.row} k={x.k} x={props.x} per={props.per} lanes={props.lanes} />
      ))}
    </>
  );
}
