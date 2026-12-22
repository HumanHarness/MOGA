// The timeline panel: the open composition's tracks (or, in a composition without tracks, its layers), top first. Each
// row has its timeline row header (its type icon in its layer label colour, pressed to pick another; its name, cut in
// the middle when too long and pressed twice to rename it; and a layer's four layer row switches in fixed columns:
// visible, solo, lock, sound) and a lane with its clips on the composition's clock, the
// playhead across them; over the lanes the time ruler, pressed to move the playhead, and the cache bar
// (timeline-ruler.tsx). A search field over the headers filters the rows by name; the gap between headers and lanes is
// dragged to size the headers. A press on a clip picks it, as a press on the stage does; either edge of a clip is dragged
// to trim it (held-timing.ts): the playhead can follow the edge, and letting go writes one trim.
// Its body dragged moves it along time and, in a track composition, onto the track under the hand (one move). A lane's
// empty space boxes elements with a stretch (timeline-lane-box.ts); the work area is a band behind the lanes.
// A switch or a label is a press, written at once (set_layers); a new name is written on Enter (edit_elements). Rows come from timeline_rows (timeline-rows.ts).
// Design: docs/decisions/timeline.md §7.8–7.12 and §7.17, docs/decisions/studio.md#timeline-panel.
import { Scroll, signal, Text, untracked, View, type GestureResponderEvent, type PinchEvent, type ViewRef, type WheelEvent } from 'nsh';
import { Button as Press } from 'nsh/base';
import { t as tr } from 'nsh/i18n';
import type { RowClip, TimelineRow } from '../../core/timeline-edit-rpc.ts';
import { rpc } from '../api';
import { registerPanel } from '../panels';
import { bind, here, onScope, scoped } from '../scope';
import { playhead, refresh, selection, tell, timelineComposition, moveTarget } from '../store';
import { IconButton, RowSwitch } from '../ui/button';
import { TextField } from '../ui/field';
import { Icon } from '../ui/icon';
import type { IconName } from '../ui/icons';
import { LABELS, LOOK, type Label, type Look } from '../ui/labels';
import { MiddleText } from '../ui/middle-text';
import { RightMenu, type MenuEntries } from '../ui/menu';
import { Empty } from '../ui/surface';
import { togglesOne } from '../ui/held';
import { inContent } from '../ui/zoom';
import { secondPress } from './double-press';
import { toggleLayer } from './feedback';
import {
  cancelMove,
  cancelSlip,
  dropMove,
  dropSlip,
  edgeDraft,
  holdMove,
  holdSlip,
  moveDraft,
  slipDraft,
  type MoveDrag,
  type MoveTo,
  type SlipDrag,
} from './held-timing';
import { clipWords, iconOfClip, iconOfRow, isFolder, labelOfClip, labelOfRow, lookOfRow } from './timeline-looks';
import { KEY_ROW, KeyChip, keyItemsOf, KeyPopover, keyRowOf, laneSlotOf, toggleOpen } from './timeline-keys';
import type { LaneSlot } from './key-pick';
import { TimeRuler } from './timeline-ruler';
import { WorkAreaBand } from './timeline-range';
import { drawnBox, laneBoxGesture } from './timeline-lane-box';
import { keyedElements, opened, pickedClip, rows, type RowEdit } from './timeline-rows';
import { ClipKeyChip, LANE, PickedClipName } from './timeline-clip-keys';
import { laneHeight, TrackFoot } from './timeline-track-height';
import { hasFader, TrackFader } from './timeline-track-volume';
import { ClipGrips } from './timeline-grip';
import { clipHalves, landing, type Half } from './timeline-halves';
import { pickedTrack, pickTrack } from './timeline-track-pick';
import { panelMoments, snapLine } from './timeline-snapping';
import { SNAP_PX, snapNear, stopAtNeighbours } from './timeline-snap';
import { sweptRows, type Slot } from './switch-sweep';
import { pickClip, DepthSwitches, CameraShade, cameraMenu } from './timeline-depth';
import { GAP, HeaderGap, headWidth } from './timeline-gap';
import { LaneCurves } from './timeline-curves';
import { clipMenu } from './timeline-clip-menu';
import { ColumnHeads, query, timelineHeader } from './timeline-header';
import { trackMenu } from './timeline-track-menu';
import { FolderStripes, LaneTrack, ROW_GAP } from './timeline-folder';
import { laneDrop, lanesTake } from './timeline-lane-drops';
import { LaneDropHints } from './timeline-lane-hints';
import { rowsUnder } from './timeline-new-track';
import { magneticOn } from './timeline-gaps';
import { layerName } from './labels';
import { pressWithTool, toolCursor, toolNow, type Tool } from './timeline-tools';
import { GapMark } from './timeline-gap-mark';
import { DRAG_PX } from './param-looks';
import { arrange, GroupHeader, GroupLane, type PanelRow } from './timeline-group';
import { KeyRowHeads, KeyRowLanes } from './timeline-key-rows';
import { TREE_STEP } from './timeline-tree';
import { SourceSpans } from './timeline-source';
import { HoldSpans } from './timeline-hold';
import { ClipName, ClipStills } from './timeline-stills';
import { ClipWave } from './timeline-wave';
import { ClipBody, faceOf } from './timeline-clip-face';
import { lit } from './feedback-lit';
import { TimelineFoot } from './timeline-foot';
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

function TimelinePane() {
  const tall = signal(0);
  const length = timeLength;
  // time on the lanes (timeline-view.ts): their content is the whole composition at the zoom, `width` points wide, and
  // is scrolled `scrollPx` points left inside the lanes' window, so a point inside it is a moment at any zoom
  const width = () => length() * pps();
  const x = (t: number) => t * pps();
  const shown = (): PanelRow[] => {
    const q = query().trim().toLowerCase();
    // group layers' rows over their layers (timeline-group.tsx); a search lists the layers alone
    // on a track composition the tracks stay and the clips that do not match are dimmed (§7.8)
    return q && rows()?.layout !== 'tracks' ? (rows()?.rows ?? []).filter((r) => nameOf(r).toLowerCase().includes(q)) : arrange(rows());
  };
  // the rows top first as the headers lay them out, for a drag down a switch column
  const slots = (): Slot[] => shown().flatMap((r) => [{ id: r.band ? null : r.id, h: laneHeight(r) }, ...keyItemsOf(r).map(() => ({ id: null, h: KEY_ROW }))]);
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
      return { id: r.id, top, h, bottom: y, locked: !!r.locked, layerLocked: !!r.layer?.locked, track: rows()?.layout === 'tracks' && !r.layer && !r.band };
    });
  };
  // a clip dragged up or down onto a track, a row or a new track; the row under a point, for a drop (timeline-new-track.ts)
  const { trackAt, rowAt } = rowsUnder(tops);
  // a moment the lanes' window shows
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
          <TimeRuler length={length} fps={() => rows()?.fps ?? 30} width={width} x={x} scroll={scrollPx} />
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
                <Each of={shown()} key={rowKey}>
                  {(row: () => PanelRow) => {
                    const r = untracked(row);
                    return (
                      <>
                        {r.band ? <GroupHeader band={r.band} height={LANE} /> : <RowHeader row={r} slots={slots} />}
                        <KeyRowHeads row={r} />
                      </>
                    );
                  }}
                </Each>
              </View>
              <HeaderGap />
              {/* the lanes' window on time, and inside it the whole composition at the zoom, scrolled to the stretch shown */}
              <View
                class="flex-1 overflow-hidden"
                onLayout={(e) => lanesRoom.set(e.bounds.size.width)}
                ref={(v: ViewRef) => laneDrop.set({ ref: v, at: (lx, ly) => ({ t: viewFrom() + lx / pps(), ...rowAt(ly) }) })}
                // library items carried over the lanes show where a new track would go; files and effect cards drop here
                {...lanesTake(rowAt)}
                testID="timeline-lanes-window"
              >
                <View class="relative" style={{ width: width(), marginLeft: -scrollPx() }} testID="timeline-lanes">
                  {/* the work area, behind the clips */}
                  <WorkAreaBand x={x} tint="bg-primary/8" testID="timeline-lanes-work-area" />
                  <Each of={shown()} key={rowKey}>
                    {(row: () => PanelRow) => {
                      const r = untracked(row);
                      return (
                        <>
                          {r.band ? (
                            <GroupLane band={r.band} x={x} per={per} height={LANE} />
                          ) : (
                            <Lane row={r} x={x} per={per} trackAt={trackAt} box={laneBoxGesture(r.id, lanes, per)} />
                          )}
                          <KeyRowLanes row={r} x={x} per={per} lanes={lanes} />
                        </>
                      );
                    }}
                  </Each>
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

/** A row's key on the panel: everything it holds, so a read that answers the same row again (the write's own refresh,
 * then live sync's) keeps its header and lane, and a press under way on them is not lost; a row that changed is drawn
 * anew from what it holds now. */
const rowKey = (r: PanelRow) => JSON.stringify(r);

type Switch = 'off' | 'solo' | 'locked' | 'muted' | 'sync';

/** How much of a clip its icon and name keep when it starts left of the stretch shown (px). */
const LABEL_KEEP = 64;

/** The kinds of clip that play a source, so Alt-drag slips them. */
const SOURCES = new Set(['video', 'audio', 'composition']);

/** A row's timeline row header: a layer's type icon in its layer label colour (pressed, the eight labels to pick from)
 * or a track's number, its name cut in the middle (pressed twice, renamed in place), and its row switches (a track's
 * also sync: whether ripples and inserts move it). */
function RowHeader(props: { row: PanelRow; slots: () => Slot[] }) {
  const r = props.row;
  const track = !r.layer;
  const w = here();
  const look = () => lookOfRow(r);
  // picked: its name on its label's container; under the pointer, paler; else no colour behind it
  const picked = () => (track ? pickedTrack() === r.id : selection()?.layer === r.id);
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
    write('set_layers', { elements: [r.id], label: l });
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
            <View style={{ width: r.tsx ? (r.depth ?? 0) * TREE_STEP : r.layer?.group ? TREE_STEP : 0 }} />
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

type TrackAt = (from: string, dy: number) => Pick<MoveTo, 'track' | 'dy' | 'newTrack' | 'line'>;

function Lane(props: { row: TimelineRow; x: (t: number) => number; per: () => number; trackAt: TrackAt; box: ReturnType<typeof laneBoxGesture> }) {
  const locked = () => !!props.row.locked || !!props.row.layer?.locked;
  const dim = () => props.row.off || props.row.layer?.off;
  // a clip of this lane drawn over another lane stays on top of it
  const lifted = () => {
    const m = moveDraft();
    return !!m?.dy && props.row.clips.some((c) => c.element === m.element);
  };
  const w = here();
  // the right-click menu of the clip under the pointer: one for the lane, so a clip drawn anew while dragged keeps its view
  // (the clip is kept when it opens: the pointer leaves it for the menu)
  const menuClip = signal<string | null>(null);
  const menu = () => {
    const id = menuClip();
    const c = id ? untracked(() => props.row.clips.find((x) => x.element === id)) : null;
    return c ? clipMenu(c, untracked(locked), w) : [];
  };
  return (
    <RightMenu items={menu} onOpenChange={(open) => open && menuClip.set(pointed())}>
      <View
        class={`relative ${dim() ? 'opacity-50' : ''}`}
        style={{ height: laneHeight(props.row), zIndex: lifted() ? 10 : 0 }}
        {...props.box}
        testID={`timeline-row-${props.row.id}`}
      >
        <LaneTrack />
        <SourceSpans row={props.row} x={props.x} look={(c) => (props.row.layer ? lookOfRow(props.row) : LOOK[labelOfClip(c)])} />
        <GapMark row={props.row} x={props.x} />
        {props.row.clips.map((c) => (
          <Clip
            filming={props.row.tsx?.filming}
            clip={c}
            look={props.row.layer ? lookOfRow(props.row) : LOOK[labelOfClip(c)]}
            folder={isFolder(props.row) ? props.row : null}
            icon={props.row.layer ? iconOfRow(props.row) : iconOfClip(c)}
            locked={locked()}
            inline={!!props.row.layer?.inline}
            x={props.x}
            per={props.per}
            trackAt={(dy) => props.trackAt(props.row.id, dy)}
            row={props.row.id}
            track={props.row.layer ? undefined : props.row}
            lane={props.row.layer ? undefined : laneHeight(props.row)}
          />
        ))}
      </View>
    </RightMenu>
  );
}

/** A clip a search on a track composition misses: its name does not hold what is typed (§7.8). */
const missed = (c: RowClip) => {
  const q = query().trim().toLowerCase();
  return !!q && rows()?.layout === 'tracks' && !(c.name ?? layerName(c.element)).toLowerCase().includes(q);
};

/** The clip the pointer is over, for its lane's right-click menu. */
const pointed = scoped<string | null>(null);

function Clip(props: {
  filming?: [number, number][];
  clip: RowClip;
  look: Look;
  /** A group's row (a folder): its members' spans are drawn along its bar, and a double press on the bar folds or opens
   * it. */
  folder: TimelineRow | null;
  /** Its kind's icon, drawn before its name, as its row header has it (on a track, where any kind goes, its own). */
  icon: IconName | null;
  locked: boolean;
  inline: boolean;
  x: (t: number) => number;
  per: () => number;
  trackAt: (dy: number) => Pick<MoveTo, 'track' | 'dy' | 'newTrack' | 'line'>;
  /** The row (track) it is on. */
  row: string;
  /** On a track: its row, for the keyframe chip of a keyed clip (timeline-clip-keys.tsx). */
  track?: TimelineRow;
  /** On a track: its lane's height (px), for its title strip and what shows under it (timeline-clip-face.tsx). */
  lane?: number;
}) {
  const c = props.clip;
  const w = here();
  /** How far the clip is drawn over (and down) while its body is dragged. */
  const held = () => {
    const m = moveDraft();
    return m?.element === c.element || m?.members?.includes(c.element) ? m : null;
  };
  const shift = () => held()?.by ?? 0;
  const start = () => {
    const d = edgeDraft();
    return (d?.element === c.element && d.edge === 'head' ? d.at : c.start) + shift();
  };
  const end = () => {
    const d = edgeDraft();
    return (d?.element === c.element && d.edge === 'tail' ? d.at : c.end) + shift();
  };
  // its body dragged sideways moves it (move_elements), caught by a moment near either edge, and in a track
  // composition up or down onto the track under the hand; a press that does not move picks it
  let x0 = 0;
  let y0 = 0;
  let drag: MoveDrag | null = null;
  let slip: SlipDrag | null = null;
  let moving = false;
  let moments: number[] = [];
  const slipped = () => {
    const s = slipDraft();
    return s?.element === c.element ? s.by : null;
  };
  // Shift on a press that does not move adds it to the pick or takes it out (⌘G groups the picked)
  let shiftHeld = false;
  let tooled: { tool: Tool; at: number } | null = null; // Blade or Pick forward (timeline-tools.tsx): acts on release
  let pressed: Half | null = null; // the half pressed, with its halves on (timeline-halves.tsx)
  const grant = (e: GestureResponderEvent, half?: Half) => {
    const r = rows();
    pressed = half ?? null;
    shiftHeld = !!e.modifiers?.shift;
    const tool = toolNow();
    tooled = !props.locked && (tool === 'blade' || tool === 'pick') ? { tool, at: start() + e.locationX * props.per() } : null;
    x0 = inContent(e).pageX;
    y0 = inContent(e).pageY;
    moving = false;
    // Alt on a clip that plays a source slips it: it stays, its source moves under it
    slip =
      r && !props.locked && (e.modifiers?.alt || toolNow() === 'slip') && SOURCES.has(c.type)
        ? { composition: timelineComposition(), element: c.element, fps: r.fps, version: r.version }
        : null;
    if (slip || tooled) {
      drag = null;
      return;
    }
    const target = r && !props.locked ? moveTarget(timelineComposition()) : null;
    drag = r && target ? { ...target, element: c.element, start: c.start, fps: r.fps, version: r.version, tracks: r.layout === 'tracks' } : null;
    moments = drag ? panelMoments({ playhead: playhead(), skipClip: c.element }) : [];
  };
  const move = (e: GestureResponderEvent) => {
    if (slip) {
      const sx = inContent(e).pageX - x0;
      if (!moving && Math.abs(sx) < DRAG_PX) return;
      moving = true;
      // dragged right, the clip shows its source from later on, as in Premiere
      return holdSlip(slip, Math.round(sx * props.per() * slip.fps) / slip.fps);
    }
    if (!drag) return;
    const dx = inContent(e).pageX - x0;
    const dy = inContent(e).pageY - y0;
    if (!moving && Math.abs(dx) < DRAG_PX && Math.abs(dy) < DRAG_PX) return;
    moving = true;
    const raw = dx * props.per();
    const reach = SNAP_PX * props.per();
    const head = snapNear(c.start + raw, moments, reach);
    const tail = snapNear(c.end + raw, moments, reach);
    const by =
      head !== null && (tail === null || Math.abs(head - c.start - raw) <= Math.abs(tail - c.end - raw)) ? head - c.start : tail !== null ? tail - c.end : raw;
    snapLine.set(head !== null && by === head - c.start ? head : tail !== null && by === tail - c.end ? tail : null);
    // whole frames, never before the composition's start; a half pressed (timeline-halves.tsx) overwrites or inserts, else
    // Ctrl/⌘ inserts, or it stops against the clip it runs into, never covering one (a gap too small for it: it stays)
    const to = props.trackAt(dy);
    // onto a new track: it is empty, so nothing stops it; off the magnetic main track, the gap it leaves closes
    if (to.newTrack !== undefined)
      return holdMove(drag, {
        by: Math.max(0, c.start + Math.round(by * drag.fps) / drag.fps) - c.start,
        ...to,
        ...(magneticOn(props.row) ? { ripple: true } : {}),
      });
    // with the magnetic main track on, what lands on track 1 always inserts (timeline-gaps.ts)
    const { half, insert } = landing(drag.tracks ? pressed : null, togglesOne(e.modifiers), drag.tracks && magneticOn(to.track ?? props.row));
    let at = Math.max(0, c.start + Math.round(by * drag.fps) / drag.fps);
    if (half === 'in' && (to.track ?? props.row) === props.row && at > c.start && at < c.end) at = c.start; // back in its own stretch: stays
    if (drag.tracks && !insert && half !== 'over') {
      const others = (rows()?.rows.find((r) => r.id === (to.track ?? props.row))?.clips ?? []).filter((x) => x.element !== c.element);
      const stop = stopAtNeighbours(at, c.end - c.start, others, drag.fps);
      if (stop === null) return holdMove(drag, { by: 0, track: null, dy: 0 });
      at = stop;
    }
    // off the magnetic main track onto another, the gap it leaves closes
    const leaves = drag.tracks && !!to.track && to.track !== props.row && magneticOn(props.row);
    holdMove(drag, { by: at - c.start, ...to, insert, overwrite: half === 'over' && !insert, ripple: leaves || half === 'in' });
  };
  const release = () => {
    if (tooled) pressWithTool(tooled.tool, c.element, props.row, tooled.at, shiftHeld, w);
    else if (slip && moving) void dropSlip(slip);
    else if (drag && moving) void dropMove(drag);
    else if (shiftHeld) toggleLayer('', c.element);
    else {
      pickClip(c.element, !!props.filming);
      pickedTrack.set(null);
      // a folder's bar pressed twice folds or opens it, as its chevron does
      if (props.folder && secondPress(`timeline-folder:${props.row}`)) toggleOpen(props.row, 'all', w);
    }
    slip = null;
    drag = null;
    moving = false;
    snapLine.set(null);
  };
  const terminate = () => {
    if (slip && moving) cancelSlip(slip);
    slip = null;
    if (drag && moving) cancelMove(drag);
    drag = null;
    moving = false;
    snapLine.set(null);
  };
  const picked = () => pickedClip(selection()?.layer, props.row, c.element);
  const look = () => props.look;
  // dimmed: an agent's change lights others, a search on a track composition misses it (§7.8), or it is hidden alone
  const dimmed = () => (lit()?.elements.size && !lit()!.elements.has(c.element)) || missed(c) || c.off;
  // on a track: a strip of its colour along its top with its name, and its stills, picture or words under it
  const face = () => (props.lane === undefined ? null : faceOf(props.lane));
  const fill = () => (picked() ? look().solid : pointed() === c.element || lit()?.elements.has(c.element) ? look().fill : look().fillSoft);
  const name = () => (
    <>
      {/* a clip that starts left of the shown stretch keeps its icon and name at the lanes' left edge (timeline-view.ts) */}
      <View style={{ width: Math.max(0, Math.min(scrollPx() - props.x(start()), props.x(end()) - props.x(start()) - LABEL_KEEP)) }} />
      <ClipName clip={c} icon={props.icon} look={look()} picked={picked()} />
      {/* its own sound turned off (set_layers muted): a crossed speaker at its right end */}
      <If when={c.muted}>
        <View class="pl-(--space-1)" accessibilityLabel={tr('timeline.clip_muted')} testID={`timeline-clip-muted-${c.element}`}>
          <Icon name="volume-x" size={12} tone={picked() ? 'background' : look().onTone} />
        </View>
      </If>
      {/* while slipped: how far its source moved, in seconds */}
      <If when={slipped() !== null}>
        <Text
          class={`pl-(--space-1) text-(length:--type-label-small) leading-(--type-label-small-line) font-medium tabular-nums ${look().on}`}
          testID={`timeline-slip-${c.element}`}
        >
          {tr('timeline.slip_by', { by: `${slipped()! > 0 ? '+' : ''}${slipped()!.toFixed(2)}` })}
        </Text>
      </If>
    </>
  );
  return (
    <View
      class={`absolute overflow-hidden rounded-(--radius-xs) ${face() ? `flex-col ${look().fillSoft}` : `flex-row items-center px-(--space-2) ${fill()}`} ${dimmed() ? 'opacity-40' : ''}`}
      style={{
        top: ROW_GAP / 2,
        bottom: ROW_GAP / 2,
        left: props.x(start()),
        width: Math.max(2, props.x(end()) - props.x(start())),
        transform: [{ translateY: held()?.dy ?? 0 }],
        cursor: toolCursor(),
      }}
      onMouseEnter={() => pointed.set(c.element)}
      onMouseLeave={() => pointed() === c.element && pointed.set(null)}
      onStartShouldSetResponder={() => true}
      onResponderGrant={grant}
      onResponderMove={move}
      onResponderRelease={release}
      onResponderTerminate={terminate}
      accessibilityLabel={clipWords(c, props.track)}
      accessibilityState={{ selected: picked() }}
      testID={`timeline-clip-${c.element}`}
    >
      <If
        when={face()}
        else={
          <>
            {/* a video's stills along it, behind its icon and name; flat colour until they come (timeline-stills.tsx) */}
            <ClipStills clip={c} x={props.x} start={start} end={end} />
            {/* its waveform: a sound's across it, a video's own sound along its foot (timeline-wave.tsx) */}
            <If when={c.wave}>
              <ClipWave clip={c} x={props.x} per={props.per} look={look()} picked={picked()} row={props.row} />
            </If>
            {name()}
          </>
        }
      >
        {(f) => (
          <>
            <View class={`flex-row items-center px-(--space-2) ${fill()}`} style={{ height: f().head }} testID={`timeline-clip-head-${c.element}`}>
              {name()}
            </View>
            <If when={f().body > 0}>
              <View class="relative flex-1 overflow-hidden" testID={`timeline-clip-body-${c.element}`}>
                <ClipBody clip={c} x={props.x} start={start} end={end} height={f().body} look={look()} picked={picked()} />
                {/* its waveform: a sound's across it, a video's own sound along its foot (timeline-wave.tsx) */}
                <If when={c.wave}>
                  <ClipWave clip={c} x={props.x} per={props.per} look={look()} picked={picked()} row={props.row} />
                </If>
              </View>
            </If>
          </>
        )}
      </If>
      <CameraShade clip={c} filming={props.filming} x={props.x} />
      <HoldSpans clip={c} x={props.x} look={look()} picked={picked()} />
      {/* a track's keyed clip's keyframe count, at its bottom right */}
      <If when={props.track}>{(t) => <ClipKeyChip clip={c} track={t()} width={props.x(end()) - props.x(start())} />}</If>
      <If when={props.folder}>{(f) => <FolderStripes folder={f()} x={props.x} from={c.start} />}</If>
      <If when={!props.locked}>
        <ClipGrips clip={c} per={props.per} inline={props.inline} halves={clipHalves(props.lane, !!props.folder)} press={{ grant, move, release, terminate }} />
      </If>
    </View>
  );
}
