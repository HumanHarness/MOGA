// Timeline rows show tracks or layers, with headers and clip lanes below the ruler and cache bar.
// Headers support selection, renaming, switches, search and resizing. Drag a clip body to move it,
// an edge to trim it, or empty space to select a group. Each drop writes a single edit.
// See timeline-rows.ts for timeline_rows and held-timing.ts for the drag preview.
// Design: docs/decisions/timeline.md §7.8–7.12 and §7.17, docs/decisions/studio.md#timeline-panel.
import { Scroll, signal, Text, untracked, View, type GestureResponderEvent, type PinchEvent, type WheelEvent } from 'nsh';
import { Button as Press } from 'nsh/base';
import { t as tr } from 'nsh/i18n';
import type { TimelineRow } from '../../core/timeline-edit-rpc.ts';
import { rpc } from '../api';
import { registerPanel } from '../panels';
import { bind, here, onScope, scoped } from '../scope';
import { playhead, refresh, selection, tell, timelineComposition } from '../store';
import { IconButton, RowSwitch } from '../ui/button';
import { TextField } from '../ui/field';
import { Icon } from '../ui/icon';
import type { IconName } from '../ui/icons';
import { LABELS, LOOK, type Label } from '../ui/labels';
import { MiddleText } from '../ui/middle-text';
import { RightMenu, type MenuEntries } from '../ui/menu';
import { Empty } from '../ui/surface';
import { inContent } from '../ui/zoom';
import { secondPress } from './double-press';
import { iconOfRow, isFolder, labelOfRow, lookOfRow } from './timeline-looks';
import { KEY_ROW, KeyChip, keyItemsOf, KeyPopover, keyRowOf, laneSlotOf, toggleOpen } from './timeline-keys';
import type { LaneSlot } from './key-pick';
import { TimeRuler } from './timeline-ruler';
import { PastEndBand, WorkAreaBand } from './timeline-range';
import { drawnBox, laneBoxGesture } from './timeline-lane-box';
import { keyedElements, opened, rows, type RowEdit } from './timeline-rows';
import { clipPicked } from './timeline-pick';
import { clipsWith, idsOf } from './timeline-clip-menu';
import './timeline-follow';
import { PickedClipName } from './timeline-clip-keys';
import { laneHeight, TrackFoot } from './timeline-track-height';
import { hasFader, TrackFader } from './timeline-track-volume';
import { pickedTrack, pickTrack } from './timeline-track-pick';
import { snapLine } from './timeline-snapping';
import { sweptRows, type Slot } from './switch-sweep';
import { DepthSwitches, cameraMenu } from './timeline-depth';
import { GAP, HeaderGap, headWidth } from './timeline-gap';
import { LaneCurves } from './timeline-curves';
import { ColumnHeads, query, timelineHeader } from './timeline-header';
import { trackMenu } from './timeline-track-menu';
import { ROW_GAP } from './timeline-folder';
import { laneDropRef, lanesTake } from './timeline-lane-drops';
import { LaneDropHints } from './timeline-lane-hints';
import { rowsUnder } from './timeline-new-track';
import { arrange } from './timeline-group';
import { KeyRowHeads, KeyRowLanes } from './timeline-key-rows';
import { Lane } from './timeline-lane';
import { TREE_STEP, type TreeRow } from './timeline-tree';
import { TimelineFoot } from './timeline-foot';
import { ComparePane } from './timeline-compare';
import { timelineCompares } from './compare-rows';
import { columnShown } from './timeline-columns';
import { lanesRoom, pps, scrollPx, scrollTimeBy, shownLength, timeLength, timeWheel, viewFrom, zoomBy } from './timeline-view';
import { errorWords } from './error-words';

export const TIMELINE = 'timeline';
/** A label colour's dot, picked from in place of a row's name. */
const DOT = 14;

/** The row whose label colours are open to pick from (its type icon pressed), if any. */
const labelling = scoped<string | null>(null);
/** The row being renamed in place (its name pressed twice), and the name typed so far. */
const renaming = scoped<string | null>(null);
const newName = scoped('');
/** A drag down a switch column (switch-sweep.ts): which switch, set to what, on which rows so far; drawn so until the
 * rows have read the write back. */
const sweep = scoped<{ k: Switch; on: boolean; ids: string[] } | null>(null);
onScope(() => {
  registerPanel({
    id: TIMELINE,
    get title() {
      return tr('panel.timeline');
    },
    icon: 'chart-no-axes-gantt',
    place: 'sub',
    order: 5,
    render: () => <TimelinePane />,
    header: timelineHeader,
  });
});

/** A row's name as the header shows it and the search matches it. */
const nameOf = (r: TimelineRow) => r.name ?? r.label;

/** The open composition's rows to edit, or the two versions its tab compares. */
function TimelinePane() {
  return (
    <If when={timelineCompares()} else={<EditPane />}>
      <ComparePane />
    </If>
  );
}

function EditPane() {
  const tall = signal(0);
  // time on the lanes (timeline-view.ts): their content is the whole composition at the zoom, `width` points wide, and
  // is scrolled `scrollPx` points left inside the lanes' window, so a point inside it is a moment at any zoom
  const width = () => timeLength() * pps();
  const x = (t: number) => t * pps();
  const shown = (): TreeRow[] => {
    const q = query().trim().toLowerCase();
    // the composition's tree; a search lists the matching rows alone
    // on a track composition the tracks stay and the clips that do not match are dimmed (§7.8)
    return q && rows()?.layout !== 'tracks'
      ? (rows()?.rows ?? []).filter((r) => nameOf(r).toLowerCase().includes(q)).map((r) => ({ ...r, depth: 0 }))
      : arrange(rows());
  };
  // the rows top first as the headers lay them out, for a drag down a switch column
  const slots = (): Slot[] => shown().flatMap((r) => [{ id: r.id, h: laneHeight(r) }, ...keyItemsOf(r).map(() => ({ id: null, h: KEY_ROW }))]);
  // the same rows as a box drawn over the lanes reads them, with each keyframe row's keyframes
  const lanes = (): LaneSlot[] =>
    shown().flatMap((r) => [
      { h: laneHeight(r), row: r.id, clips: r.clips },
      ...keyItemsOf(r).map(({ row, k }) => (typeof k === 'string' ? { h: KEY_ROW } : laneSlotOf(row, k, KEY_ROW))),
    ]);
  const per = () => 1 / pps();
  // each row's top and height down the lanes, top first, with its keyframe rows
  const tops = () => {
    let y = 0;
    return shown().map((r) => {
      const top = y;
      const h = laneHeight(r);
      y += h + keyItemsOf(r).length * KEY_ROW;
      return { id: r.id, top, h, bottom: y, locked: !!r.locked, layerLocked: !!r.layer?.locked, track: rows()?.layout === 'tracks' && !r.layer };
    });
  };
  // a clip dragged up or down onto a track, a row or a new track; the row under a point, for a drop (timeline-new-track.ts)
  const { trackAt, rowAt } = rowsUnder(tops);
  const dropRef = laneDropRef((lx, ly) => ({ t: viewFrom() + lx / pps(), ...rowAt(ly) }));
  const inView = (t: number) => t >= viewFrom() && t <= viewFrom() + shownLength();
  const wheel = (e: WheelEvent, at: number) => {
    const m = timeWheel(e);
    if (!m) return;
    if ('zoom' in m) return zoomBy(m.zoom, Math.max(0, Math.min(lanesRoom(), at)));
    scrollTimeBy(m.scroll);
  };
  return (
    <If
      when={timelineComposition() && rows()?.rows.length}
      else={<Empty icon="chart-no-axes-gantt" title={tr('timeline.empty_title')} body={tr('timeline.empty_body')} />}
    >
      <View class="flex-1 px-(--space-2) py-(--space-1)" onLayout={(e) => tall.set(e.bounds.size.height)} testID="timeline-panel">
        <View class="flex-row items-stretch pb-(--space-1)">
          {/* the switch columns' heads, where the search field was: it is in the panel header now */}
          <View class="flex-row items-center" style={{ width: headWidth() }}>
            <ColumnHeads />
          </View>
          <View style={{ width: GAP }} />
          <TimeRuler length={timeLength} fps={() => rows()?.fps ?? 30} width={width} x={x} scroll={scrollPx} />
        </View>
        {/* a wheel here zooms or scrolls time (§7.16); it only listens around the rows' scroll, which still scrolls them */}
        <View
          class="flex-1"
          onWheel={bind((e: WheelEvent) => wheel(e, e.position.x - headWidth() - GAP))}
          onPinch={bind((e: PinchEvent) => zoomBy(1 + e.delta, e.position.x - headWidth() - GAP))}
        >
          <View class="absolute top-0 bottom-0 left-0 rounded-(--radius-sm) bg-surface-container" style={{ width: headWidth(), pointerEvents: 'none' }} />
          <Scroll class="flex-1" testID="timeline-scroll">
            <View class="flex-row">
              <View style={{ width: headWidth() }}>
                <Each of={shown()} key={rowId}>
                  {(row: () => TreeRow) => (
                    <>
                      <Each of={[row()]} key={rowKey}>
                        {(same: () => TreeRow) => {
                          const r = untracked(same);
                          return <RowHeader row={r} slots={slots} />;
                        }}
                      </Each>
                      <KeyRowHeads row={row()} />
                    </>
                  )}
                </Each>
              </View>
              <HeaderGap />
              {/* the lanes' window on time, and inside it the whole composition at the zoom, scrolled to the stretch shown */}
              <View
                class="flex-1 overflow-hidden"
                onLayout={(e) => lanesRoom.set(e.bounds.size.width)}
                ref={dropRef}
                // library items carried over the lanes show where a new track would go; files and effect cards drop here
                {...lanesTake(rowAt)}
                testID="timeline-lanes-window"
              >
                <View class="relative" style={{ width: width(), marginLeft: -scrollPx() }} testID="timeline-lanes">
                  {/* the work area, behind the clips */}
                  <WorkAreaBand x={x} tint="bg-primary/8" testID="timeline-lanes-work-area" />
                  <Each of={shown()} key={rowId}>
                    {(row: () => TreeRow) => {
                      const id = untracked(row).id;
                      return (
                        <>
                          <Lane row={row()} x={x} per={per} trackAt={trackAt} box={laneBoxGesture(id, lanes, per)} />
                          <KeyRowLanes row={row()} x={x} per={per} lanes={lanes} />
                        </>
                      );
                    }}
                  </Each>
                  <PastEndBand x={x} testID="timeline-lanes-past-end" />
                  <LaneDropHints />
                  {/* a box being drawn to pick the keyframes inside it, or from a lane's empty space the elements it touches */}
                  <If when={drawnBox()}>
                    {(b) => <View class="absolute rounded-(--radius-xs) bg-primary/15" style={{ ...b().at, pointerEvents: 'none' }} testID={b().id} />}
                  </If>
                  <KeyPopover x={x} />
                </View>
              </View>
            </View>
          </Scroll>
          {/* the playhead's line down the whole panel, however few rows */}
          <If when={inView(playhead())}>
            <View
              class="absolute top-0 bottom-0 w-px bg-primary"
              style={{ left: headWidth() + GAP + x(playhead()) - scrollPx(), pointerEvents: 'none' }}
              testID="timeline-playhead"
            />
          </If>
          {/* where a drag snapped */}
          <If when={snapLine() !== null && inView(snapLine()!)}>
            <View
              class="absolute top-0 bottom-0 w-px bg-tertiary"
              style={{ left: headWidth() + GAP + x(snapLine() ?? 0) - scrollPx(), pointerEvents: 'none' }}
              testID="timeline-snap-line"
            />
          </If>
        </View>
        <LaneCurves left={() => headWidth() + GAP} room={() => tall() * 0.55} />
        <TimelineFoot />
      </View>
    </If>
  );
}

/** A row's place on the panel, kept while the row is there: its lane and its keyframe rows draw what changed in it in
 * place, so a clip dragged or a value typed when the rows are read again is not taken away (#2457, #2458). */
const rowId = (r: TreeRow) => r.id;
/** A row's header's key: everything it holds, so a header whose row changed is drawn anew from what it holds now. */
const rowKey = (r: TreeRow) => JSON.stringify(r);

type Switch = 'off' | 'solo' | 'locked' | 'muted' | 'sync';

/** A row's timeline row header: a layer's type icon in its layer label colour (pressed, the eight labels to pick from)
 * or a track's number, its name cut in the middle (pressed twice, renamed in place), and its row switches (a track's
 * also sync: whether ripples and inserts move it). */
function RowHeader(props: { row: TreeRow; slots: () => Slot[] }) {
  const r = props.row;
  const track = !r.layer;
  const w = here();
  const look = () => lookOfRow(r);
  // picked: its name on its label's container; under the pointer, paler; else no colour behind it
  const picked = () => (track ? pickedTrack() === r.id : clipPicked(r.id, r.id));
  const write = (...[op, input]: RowEdit<'set_track' | 'set_layers' | 'edit_elements' | 'add_track' | 'delete_track' | 'move_track'>) => {
    const v = rows()?.version;
    return rpc(op, { composition: timelineComposition(), ...input, ...(v ? { base: v } : {}) }, w).then(
      () => w.run(refresh),
      (e: unknown) => w.run(() => tell(errorWords(e))),
    );
  };
  /** A switch as the document has it (a track syncs unless it says not to). */
  const now = (k: Switch) => (k === 'sync' ? r.sync !== false : !!(track ? r[k] : r.layer?.[k as Exclude<Switch, 'sync'>]));
  /** Sets a switch on rows: set_track on tracks, set_layers on layers. */
  const put = (ids: string[], k: Switch, on: boolean) =>
    track ? write('set_track', { tracks: ids, [k]: on }) : write('set_layers', { elements: ids, [k]: on });
  const set = (k: Switch, on: boolean) => void put([r.id], k, on);
  /** A switch as drawn: as a drag down its column sets it, else as the document has it. */
  const val = (k: Switch) => {
    const s = sweep();
    return s?.k === k && s.ids.includes(r.id) ? s.on : now(k);
  };
  const pick = (l: Label | null) => {
    labelling.set(null);
    // every picked layer when this row is one of them, as a clip's menu
    const own = r.clips.find((c) => c.element === r.id);
    write('set_layers', { elements: own ? idsOf(clipsWith(own)) : [r.id], label: l });
  };
  const rename = () => {
    const name = newName().trim();
    renaming.set(null);
    if (track) {
      if (name !== (r.name ?? '')) write('set_track', { tracks: [r.id], name });
    } else if (name && name !== nameOf(r)) write('edit_elements', { elements: [{ element: r.id, name }] });
  };
  // a press sets it here; a drag down its column (claimed once the pointer has moved a few points up or down) sets it
  // the same on every row it passes, written once when let go
  const sw = (k: Switch, icon: IconName, label: string, selected: boolean) => {
    let y0 = 0;
    const has = (id: string) => track || k !== 'muted' || !!rows()?.rows.find((x) => x.id === id)?.layer?.sound;
    return (
      <View
        onMoveShouldSetResponderCapture={(_, g) => Math.abs(g.dy) > 4 && Math.abs(g.dy) > Math.abs(g.dx)}
        onResponderGrant={(e: GestureResponderEvent) => {
          y0 = inContent(e).pageY;
          sweep.set({ k, on: !now(k), ids: [r.id] });
        }}
        onResponderMove={(e: GestureResponderEvent) => {
          const s = sweep();
          if (s) sweep.set({ ...s, ids: sweptRows(props.slots(), r.id, inContent(e).pageY - y0).filter(has) });
        }}
        onResponderRelease={() => {
          const s = sweep();
          if (!s) return;
          void put(s.ids, k, s.on).finally(() => w.run(() => sweep.set(null)));
        }}
        onResponderTerminate={() => sweep.set(null)}
        testID={`timeline-${k}-col-${r.id}`}
      >
        <RowSwitch icon={icon} label={label} on={selected} onPress={() => set(k, !now(k))} testID={`timeline-${k}-${r.id}`} />
      </View>
    );
  };
  const blank = <View class="h-8 w-8" />;
  // a track tall enough for a second line shows its fader there
  const fader = () => track && hasFader(r);
  const nameClass = 'text-(length:--type-label-large) leading-(--type-label-large-line) text-foreground';
  const startRename = () => {
    newName.set(track ? (r.name ?? '') : nameOf(r));
    renaming.set(r.id);
  };
  // its right-click menu: what a double press and its icon do, for a person who looks for them there
  const menu = (): MenuEntries =>
    r.layer
      ? [
          { label: tr('timeline.rename'), icon: 'pencil-line', onSelect: startRename, testID: `menu-timeline-rename-${r.id}` },
          ...cameraMenu(r),
          { label: tr('timeline.pick_label'), icon: 'palette', onSelect: () => labelling.set(r.id), testID: `menu-timeline-label-${r.id}` },
        ]
      : [{ label: tr('timeline.rename'), icon: 'pencil-line', onSelect: startRename, testID: `menu-timeline-rename-${r.id}` }, ...trackMenu(r, write)];
  // the row's state switches, in fixed columns at its left as After Effects has them, so a drag down a column sets them
  // on every row it passes (a track's also its sync)
  const states = (
    <View class="flex-row" testID={`timeline-switches-${r.id}`}>
      {/* only the columns picked in the bottom bar (timeline-columns.tsx) */}
      <If when={columnShown('off')}>
        {val('off') ? sw('off', 'eye-off', tr('timeline.switch_show'), false) : sw('off', 'eye', tr('timeline.switch_hide'), false)}
      </If>
      <If when={columnShown('solo')}>{sw('solo', 'circle-dot', tr('timeline.switch_solo'), val('solo'))}</If>
      <If when={columnShown('locked')}>{sw('locked', 'lock', val('locked') ? tr('timeline.switch_unlock') : tr('timeline.switch_lock'), val('locked'))}</If>
      <If when={columnShown('muted')}>
        {track || r.layer?.sound
          ? val('muted')
            ? sw('muted', 'volume-x', tr('timeline.switch_unmute'), false)
            : sw('muted', 'volume-2', tr('timeline.switch_mute'), false)
          : blank}
      </If>
      {/* a track's sync: whether ripples and inserts move what is on it */}
      <If when={track && columnShown('sync')}>
        {val('sync') ? sw('sync', 'link', tr('timeline.switch_unsync'), false) : sw('sync', 'unlink', tr('timeline.switch_sync'), false)}
      </If>
    </View>
  );
  return (
    <RightMenu items={menu}>
      <View class="justify-center" style={{ height: laneHeight(r), paddingTop: ROW_GAP / 2, paddingBottom: ROW_GAP / 2 }} testID={`timeline-head-row-${r.id}`}>
        <View
          class={`flex-1 justify-center rounded-(--radius-sm) ${r.layer?.off || r.off ? 'opacity-60' : ''} ${picked() ? (track ? 'bg-secondary-container' : look().fill) : track ? 'hover:bg-surface-container-high' : look().hover}`}
        >
          <View class={`flex-row items-center gap-(--space-1) ${fader() ? 'h-8' : 'flex-1'}`}>
            {states}
            {/* a composition in TSX: a step in for each element it is in (timeline-tree.ts); a group layer's members one step */}
            <View style={{ width: r.depth * TREE_STEP }} />
            {/* a track's opens its picked clip's values */}
            <If when={!!keyRowOf(r)} else={<View class="h-6 w-6" />}>
              <IconButton
                icon={opened()[r.id] === 'all' ? 'chevron-down' : 'chevron-right'}
                label={opened()[r.id] === 'all' ? tr('timeline.close_values') : tr('timeline.open_values')}
                size="sm"
                onPress={() => toggleOpen(r.id, 'all', w, keyedElements(r, selection()))}
                testID={`timeline-open-${r.id}`}
              />
            </If>
            {/* a track has no type icon (it holds anything): its number, as its clips are counted from the bottom */}
            <If when={track}>
              <View
                class="h-5 min-w-6 items-center justify-center rounded-(--radius-xs) bg-secondary-container px-(--space-1)"
                testID={`timeline-track-number-${r.id}`}
              >
                <Text class="text-(length:--type-label-small) leading-(--type-label-small-line) font-semibold text-on-secondary-container">{r.label}</Text>
              </View>
            </If>
            <If when={!track}>
              <Press
                class="h-7 w-7 items-center justify-center rounded-(--radius-sm) hover:bg-surface-container-high"
                onPress={() => labelling.set(labelling() === r.id ? null : r.id)}
                accessibilityLabel={tr('timeline.pick_label')}
                testID={`timeline-type-${r.id}`}
              >
                <Icon name={iconOfRow(r)} size={16} tone={look().ink} />
              </Press>
            </If>
            <If
              when={labelling() === r.id}
              else={
                <If
                  when={renaming() === r.id}
                  else={
                    <Press
                      class="flex-1 flex-row"
                      onPress={(e?: { clickCount?: number }) => {
                        // a track's name pressed once picks the track (§7.1)
                        if (track) pickTrack(r.id);
                        if ((e?.clickCount ?? 1) > 0 && (secondPress(`timeline-name:${r.id}`) || (e?.clickCount ?? 0) >= 2)) startRename();
                      }}
                      testID={`timeline-name-${r.id}`}
                    >
                      <MiddleText
                        text={track ? (r.name ?? tr('timeline.track_untitled')) : nameOf(r)}
                        class={
                          track && !r.name
                            ? nameClass.replace('text-foreground', 'text-muted-foreground')
                            : picked()
                              ? nameClass.replace('text-foreground', look().on)
                              : nameClass
                        }
                      />
                    </Press>
                  }
                >
                  <View class="flex-1">
                    <TextField
                      value={newName()}
                      onChange={newName.set}
                      onSubmit={rename}
                      onEscape={() => renaming.set(null)}
                      onBlur={() => undefined}
                      autoFocus
                      selectTextOnFocus
                      label={tr('timeline.rename')}
                      testID={`timeline-rename-${r.id}`}
                    />
                  </View>
                </If>
              }
            >
              <View class="flex-1 flex-row items-center gap-(--space-1)" testID={`timeline-labels-${r.id}`}>
                {LABELS.map((l) => (
                  <Press
                    class={`items-center justify-center rounded-(--radius-full) ${LOOK[l].solid}`}
                    style={{ width: DOT, height: DOT }}
                    onPress={() => pick(l)}
                    accessibilityLabel={tr(`timeline.label_${l}`)}
                    testID={`timeline-label-${l}-${r.id}`}
                  >
                    <If when={labelOfRow(r) === l}>
                      <Icon name="check" size={10} tone="background" />
                    </If>
                  </Press>
                ))}
                <IconButton icon="rotate-ccw" label={tr('timeline.label_reset')} size="sm" onPress={() => pick(null)} testID={`timeline-label-reset-${r.id}`} />
              </View>
            </If>
            <If when={track}>
              <PickedClipName row={r} />
            </If>
            <If when={labelling() !== r.id}>
              <KeyChip row={r} />
            </If>
            {/* a TSX row's property switches, right-aligned: its 3D switch, motion blur and parent; a group is a folder of
              rows and has none (docs/decisions/tsx-expressions.md#layers-and-nodes) */}
            <If when={!!r.tsx && !isFolder(r) && labelling() !== r.id}>
              <DepthSwitches row={r} />
            </If>
          </View>
          {/* a tall track's fader, under its switches */}
          <If when={fader()}>
            <TrackFader row={r} />
          </If>
        </View>
        <TrackFoot row={r} />
      </View>
    </RightMenu>
  );
}
