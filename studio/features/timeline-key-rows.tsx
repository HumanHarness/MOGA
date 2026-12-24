// The rows an opened layer (or a track, for its picked clip: timeline-keys.tsx keyRowOf) shows under it on the timeline
// panel (keyItemsOf), each as its header and its lane: a camera's fold (transform, lens), a node's group header (a
// track's clip's nodes, NodeFold), a text animator's group header (timeline-units.tsx), or a value's keyframe row.
import { Text, untracked, View, type JSX } from 'nsh';
import { Button as Press } from 'nsh/base';
import type { TimelineRow } from '../../core/timeline-edit-rpc.ts';
import { CameraFold, KEY_ROW, KeyHeader, keyItemsOf, KeyLane, nodeShown, nodesOpen, type KeyItem, type KeyParam } from './timeline-keys';
import { opened } from './timeline-rows';
import { Icon } from '../ui/icon';
import { nodeIcon } from './node-look';
import type { LaneSlot } from './key-pick';
import { TimelineUnitsHeader, UnitsLane } from './timeline-units';
import { isUnitsHead } from './unit-rows';

type KeyRow = KeyItem['k'];

/** Drawn anew from its row whenever it changed: for the rows that hold no field or press of their own. */
function Fresh(props: { row: TimelineRow & { depth?: number }; draw: (row: TimelineRow & { depth?: number }) => JSX.Element }) {
  return (
    <Each of={[props.row]} key={(r: TimelineRow) => JSON.stringify(r)}>
      {(same: () => TimelineRow & { depth?: number }) => props.draw(untracked(same))}
    </Each>
  );
}

// a value's row is kept, and follows its row and value as they change; its kind (`k`'s) never changes under its key
function KeyRowHead(props: { row: TimelineRow & { depth?: number }; k: KeyRow; track: string }) {
  const k = untracked(() => props.k);
  return k === 'node' ? (
    <Fresh row={props.row} draw={(row) => <NodeFold row={row} track={props.track} />} />
  ) : typeof k === 'string' ? (
    <Fresh row={props.row} draw={(row) => <CameraFold row={row} group={k} />} />
  ) : isUnitsHead(k) ? (
    <Fresh row={props.row} draw={(row) => <TimelineUnitsHeader row={row} />} />
  ) : (
    <KeyHeader row={props.row} param={props.k as KeyParam} />
  );
}

function KeyRowLane(props: { row: TimelineRow; k: KeyRow; x: (t: number) => number; per: () => number; lanes: () => readonly LaneSlot[] }) {
  const k = untracked(() => props.k);
  if (typeof k === 'string') return <View style={{ height: KEY_ROW }} />;
  if (isUnitsHead(k)) return <Fresh row={props.row} draw={(row) => <UnitsLane row={row} x={props.x} per={props.per} />} />;
  return <KeyLane row={props.row} param={props.k as KeyParam} x={props.x} per={props.per} lanes={props.lanes} />;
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

/** A keyframe row's place under its row, kept while that value is shown: what changed in it is drawn in place, so a value
 * being typed when the rows are read again is not taken away (#2458). */
const itemKey = (x: KeyItem) => `${x.row.id}:${typeof x.k === 'string' ? x.k : `value:${x.k.name}`}`;

/** An opened row's rows' headers, top first. */
export function KeyRowHeads(props: { row: TimelineRow & { depth?: number } }) {
  return (
    <Each of={keyItemsOf(props.row)} key={itemKey}>
      {(x: () => KeyItem) => <KeyRowHead row={x().row} k={x().k} track={props.row.id} />}
    </Each>
  );
}

/** An opened row's rows' lanes, top first. */
export function KeyRowLanes(props: { row: TimelineRow; x: (t: number) => number; per: () => number; lanes: () => readonly LaneSlot[] }) {
  return (
    <Each of={keyItemsOf(props.row)} key={itemKey}>
      {(x: () => KeyItem) => <KeyRowLane row={x().row} k={x().k} x={props.x} per={props.per} lanes={props.lanes} />}
    </Each>
  );
}
