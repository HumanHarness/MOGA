// The timeline panel's header and column heads (timeline-panel.tsx, #1814). The search field sits in the panel header
// right after its title. The magnet, the magnetic main track (track compositions), the cut buttons and the add button
// sit at the header's right end. The room above
// the row headers names the switch columns, as After Effects does: the state switches (visible, solo, lock, sound, and
// a track's sync) at the left, the 3D, motion blur and parent switches of a composition in TSX at the right.
import { signal, View } from 'nsh';
import { Popover } from 'nsh/base';
import type { HeaderGroup } from '../panels';
import { t as tr } from 'nsh/i18n';
import { IconButton } from '../ui/button';
import { TextField } from '../ui/field';
import { Icon } from '../ui/icon';
import type { IconName } from '../ui/icons';
import { scoped } from '../scope';
import { magnetic, setParamsView, snapping } from './params';
import { keysHere } from '../key-store';
import { edgePreview, followingEdge } from './timeline-edge-follow';
import { AddButton } from './timeline-add';
import { CutButtons } from './timeline-depth';
import { rows } from './timeline-rows';
import { columnShown } from './timeline-columns';
import { toolGroups } from './timeline-tools';
import { timelineCompares } from './compare-rows';
import { compareHeader } from './timeline-compare-header';

/** What the search field holds: rows whose name has it show. */
export const query = scoped('');
const editingSearch = scoped(false);

/** The search field, in the panel header after its title. */
function TimelineSearch(props: { focus?: boolean }) {
  return (
    <View style={{ width: 240 }}>
      <TextField
        autoFocus={props.focus || editingSearch()}
        onFocus={() => editingSearch.set(true)}
        onBlur={() => editingSearch.set(false)}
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

function SearchButton() {
  const open = signal(editingSearch());
  return (
    <Popover
      open={open()}
      onOpenChange={({ open: o }) => {
        open.set(o);
        if (!o) editingSearch.set(false);
      }}
      placement="bottom"
      align="start"
      offset={6}
      popupClass="rounded-(--radius-lg) bg-surface-container-high p-(--space-3) shadow-lg"
      trigger={
        <View
          accessibilityLabel={tr('timeline.search_layers')}
          testID="timeline-search-button"
          class={`h-8 w-8 items-center justify-center rounded-(--radius-full) ${query() || open() ? 'bg-secondary-container' : 'hover:bg-accent'}`}
        >
          <Icon name="search" size={18} tone={query() || open() ? 'on-secondary-container' : 'muted-foreground'} />
        </View>
      }
    >
      <TimelineSearch focus />
    </Popover>
  );
}

function EdgeFollowButton() {
  const preview = edgePreview();
  const label = () => tr('timeline.edge_follow');
  const hint = () => {
    const keys = keysHere('edge-follow');
    return keys ? label() + '\n' + tr('timeline.edge_follow_key', { keys }) : label();
  };
  // PressUp also fires on pointer cancellation. Only a completed press can save the switch.
  let tap = true;
  return (
    <IconButton
      icon="scan-eye"
      label={tr('timeline.edge_follow')}
      hint={hint()}
      size="sm"
      selected={followingEdge()}
      onPressDown={() => preview.down(null, Date.now())}
      onPressUp={() => {
        tap = preview.buttonUp(Date.now());
      }}
      onPress={() => {
        if (tap) preview.toggle();
      }}
      testID="timeline-edge-follow"
    />
  );
}

/** What finds and edits rows: none of it while two versions are compared. */
const editGroups: HeaderGroup[] = [
  { leading: true, priority: 4, render: () => <TimelineSearch />, compact: { width: 32, render: () => <SearchButton /> } },
  {
    priority: 3,
    words: true,
    render: () => (
      <IconButton
        icon="magnet"
        label={snapping() ? tr('timeline.snap_off') : tr('timeline.snap_on')}
        size="sm"
        selected={snapping()}
        onPress={() => setParamsView({ snap: !snapping() })}
        testID="timeline-snap"
      />
    ),
  },
  { priority: 3, words: true, render: () => <EdgeFollowButton /> },
  {
    priority: 2,
    when: () => rows()?.layout === 'tracks',
    words: true,
    render: () => (
      <IconButton
        icon="arrow-left-to-line"
        label={magnetic() ? tr('timeline.magnetic_off') : tr('timeline.magnetic_on')}
        size="sm"
        selected={magnetic()}
        onPress={() => setParamsView({ magnetic: !magnetic() })}
        testID="timeline-magnetic"
      />
    ),
  },
  { priority: 1, when: () => !!rows()?.rows.some((r) => r.tsx?.filming), render: () => <CutButtons /> },
  ...toolGroups,
  { priority: 5, words: true, render: () => <AddButton /> },
];

export const timelineHeader: HeaderGroup[] = [...editGroups.map((g) => ({ ...g, when: () => !timelineCompares() && (g.when?.() ?? true) })), ...compareHeader];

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
