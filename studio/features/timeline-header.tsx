// The timeline panel's header and column heads (timeline-panel.tsx, #1814). The search field sits in the panel header
// right after its title. The magnet, the magnetic main track (track compositions), the cut buttons and the add button
// sit at the header's right end. The room above
// the row headers names the switch columns, as After Effects does: the state switches (visible, solo, lock, sound, and
// a track's sync) at the left, the 3D, motion blur and parent switches of a composition in TSX at the right.
import { View } from 'nsh';
import { t as tr } from 'nsh/i18n';
import { IconButton } from '../ui/button';
import { TextField } from '../ui/field';
import { Icon } from '../ui/icon';
import type { IconName } from '../ui/icons';
import { scoped } from '../scope';
import { magnetic, setParamsView, snapping } from './params';
import { AddButton } from './timeline-add';
import { CutButtons } from './timeline-depth';
import { rows } from './timeline-rows';
import { columnShown } from './timeline-columns';

/** What the search field holds: rows whose name has it show. */
export const query = scoped('');

/** The search field, in the panel header after its title. */
export function TimelineSearch() {
  return (
    <View style={{ width: 240 }}>
      <TextField
        value={query()}
        onChange={(v) => query.set(v)}
        icon="search"
        label={tr('timeline.search_layers')}
        placeholder={tr('timeline.search_layers')}
        testID="timeline-search"
      />
    </View>
  );
}

/** The magnet, the cut buttons of a composition with a camera that films, and the add button, at the header's right. */
export function TimelineTools() {
  return (
    <View class="flex-row items-center gap-(--space-1)">
      {/* the magnet, the play bar's too: drags stop at the playhead, edges, keyframes and whole seconds */}
      <IconButton
        icon="magnet"
        label={snapping() ? tr('timeline.snap_off') : tr('timeline.snap_on')}
        size="sm"
        selected={snapping()}
        onPress={() => setParamsView({ snap: !snapping() })}
        testID="timeline-snap"
      />
      {/* the magnetic main track (N, track compositions): track 1 edits without leaving gaps (timeline-gaps.ts) */}
      <If when={rows()?.layout === 'tracks'}>
        <IconButton
          icon="arrow-left-to-line"
          label={magnetic() ? tr('timeline.magnetic_off') : tr('timeline.magnetic_on')}
          size="sm"
          selected={magnetic()}
          onPress={() => setParamsView({ magnetic: !magnetic() })}
          testID="timeline-magnetic"
        />
      </If>
      <If when={rows()?.rows.some((r) => r.tsx?.filming)}>
        <CutButtons />
      </If>
      <AddButton />
    </View>
  );
}

/** One column's head: its switch's icon, as wide as the switch under it. */
function Head(props: { icon: IconName; label: string; id: string }) {
  return (
    <View class="h-8 w-8 items-center justify-center" accessibilityLabel={props.label} testID={`timeline-col-${props.id}`}>
      <Icon name={props.icon} size={14} tone="muted-foreground" />
    </View>
  );
}

/** The switch columns' heads over the row headers, lined up with the switches of every row. */
export function ColumnHeads() {
  const tracks = () => rows()?.layout === 'tracks';
  const tsx = () => rows()?.rows.some((r) => !!r.tsx) ?? false;
  return (
    <View class="flex-1 flex-row items-center" testID="timeline-col-heads">
      {/* only the columns picked in the bottom bar (timeline-columns.tsx) */}
      <If when={columnShown('off')}>
        <Head icon="eye" label={tr('timeline.switch_hide')} id="off" />
      </If>
      <If when={columnShown('solo')}>
        <Head icon="circle-dot" label={tr('timeline.switch_solo')} id="solo" />
      </If>
      <If when={columnShown('locked')}>
        <Head icon="lock" label={tr('timeline.switch_lock')} id="locked" />
      </If>
      <If when={columnShown('muted')}>
        <Head icon="volume-2" label={tr('timeline.switch_mute')} id="muted" />
      </If>
      <If when={tracks() && columnShown('sync')}>
        <Head icon="link" label={tr('timeline.switch_sync')} id="sync" />
      </If>
      <View class="flex-1" />
      <If when={tsx()}>
        <If when={columnShown('depth')}>
          <Head icon="box" label={tr('timeline.switch_depth')} id="depth" />
        </If>
        <If when={columnShown('blur')}>
          <Head icon="motion-blur" label={tr('timeline.motion_blur')} id="blur" />
        </If>
        <If when={columnShown('parent')}>
          <Head icon="link" label={tr('timeline.parent')} id="parent" />
        </If>
      </If>
    </View>
  );
}
