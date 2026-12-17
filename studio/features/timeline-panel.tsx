// The timeline panel: the open composition's tracks (or, in a composition without tracks, its layers), top first. Each
// row has its timeline row header (its type icon in its layer label colour, pressed to pick another; its name, cut in
// the middle when too long and pressed twice to rename it; and a layer's four layer row switches in fixed columns:
// visible, solo, lock, sound) and a lane with its clips on the composition's clock, the
// playhead across them; over the lanes the time ruler, pressed to move the playhead, and the cache bar
// (timeline-ruler.tsx). A search field over the headers filters the rows by name; the gap between headers and lanes is
// dragged to size the headers. A press on a clip picks it, as a press on the stage does; either edge of a clip is dragged
// to trim it (held-timing.ts): only the panel and the playhead move while it is held, and letting go writes one trim.
// Its body dragged moves it along time and, in a track composition, onto the track under the hand (one move). A lane's
// empty space boxes elements with a stretch (timeline-lane-box.ts); the work area is a band behind the lanes.
// A switch or a label is a press, written at once (set_layers); a new name is written on Enter (edit_elements). Rows come from timeline_rows (timeline-rows.ts).
// Design: docs/decisions/timeline.md §7.8–7.12 and §7.17, docs/decisions/studio.md#timeline-panel.
import { Scroll, signal, Text, untracked, View, type GestureResponderEvent, type ViewRef } from 'nsh';
import { Button as Press } from 'nsh/base';
import { t as tr } from 'nsh/i18n';
import type { RowClip, TimelineRow } from '../../core/timeline-edit-rpc.ts';
import { rpc } from '../api';
import { registerPanel } from '../panels';
import { here, onScope, scoped } from '../scope';
import { playhead, refresh, selection, tell, timelineComposition } from '../store';
import { IconButton } from '../ui/button';
import { TRIM } from '../ui/cursors';
import { TextField } from '../ui/field';
import { Icon } from '../ui/icon';
import type { IconName } from '../ui/icons';
import { LABELS, LOOK, type Label } from '../ui/labels';
import { MiddleText } from '../ui/middle-text';
import { RightMenu, type MenuEntries } from '../ui/menu';
import { afterYes } from '../ui/ask';
import { Empty } from '../ui/surface';
import { togglesOne } from '../ui/held';
import { inContent } from '../ui/zoom';
import { secondPress } from './double-press';
import { toggleLayer } from './feedback';
import {
  cancelEdge,
  cancelMove,
  cancelSlip,
  dropEdge,
  dropMove,
  dropSlip,
  edgeDraft,
  holdEdge,
  holdMove,
  holdSlip,
  moveDraft,
  slipDraft,
  type EdgeDrag,
  type MoveDrag,
  type MoveTo,
  type SlipDrag,
} from './held-timing';
import { iconOfClip, iconOfRow, labelOfClip, labelOfRow } from './timeline-looks';
import { CameraFold, KEY_ROW, KeyChip, KeyHeader, KeyLane, KeyPopover, keyRowsOf, laneSlotOf, toggleOpen } from './timeline-keys';
import type { LaneSlot } from './key-pick';
import { TimeRuler } from './timeline-ruler';
import { WorkAreaBand } from './timeline-range';
import { drawnBox, laneBoxGesture } from './timeline-lane-box';
import { opened, rows } from './timeline-rows';
import { panelMoments, snapLine } from './timeline-snapping';
import { SNAP_PX, snapNear, stopAtNeighbours } from './timeline-snap';
import { sweptRows, type Slot } from './switch-sweep';
import { pickClip, DepthSwitches, CutButtons, CameraShade, cameraMenu } from './timeline-depth';
import { GAP, HeaderGap, headWidth } from './timeline-gap';
import { setParamsView, snapping } from './params';
import { LaneCurves } from './timeline-curves';
import { clipMenu } from './timeline-clip-menu';
import { AddButton } from './timeline-add';
import { laneDrop } from './timeline-drop';
import { DRAG_PX } from './param-looks';
import { arrange, GroupHeader, GroupLane, type PanelRow } from './timeline-group';
import { UnitsHeader, UnitsLane } from './timeline-units';
import { isUnitsHead } from './unit-rows';
import { TREE_STEP } from './timeline-tree';
import { SourceSpans } from './timeline-source';
import { lit } from './feedback-lit';
import { layerName } from './labels';

export const TIMELINE = 'timeline';
const LANE = 32;
/** How wide the grip at each end of a clip is. */
const GRIP = 6;
/** A label colour's dot, picked from in place of a row's name. */
const DOT = 14;

/** What the search field holds: rows whose name has it show. */
const query = scoped('');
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
  });
});

/** A row's name as the header shows it and the search matches it. */
const nameOf = (r: TimelineRow) => r.name ?? r.label;

function TimelinePane() {
  const width = signal(0);
  const tall = signal(0);
  const length = () => Math.max(rows()?.duration ?? 0, 1e-3);
  const x = (t: number) => (t / length()) * width();
  const shown = (): PanelRow[] => {
    const q = query().trim().toLowerCase();
    // group layers' rows over their layers (timeline-group.tsx); a search lists the layers alone
    return q ? (rows()?.rows ?? []).filter((r) => nameOf(r).toLowerCase().includes(q)) : arrange(rows());
  };
  // the rows top first as the headers lay them out, for a drag down a switch column
  const slots = (): Slot[] => shown().flatMap((r) => [{ id: r.band ? null : r.id, h: LANE }, ...keyRowsOf(r).map(() => ({ id: null, h: KEY_ROW }))]);
  // the same rows as a box drawn over the lanes reads them, with each keyframe row's keyframes
  const lanes = (): LaneSlot[] =>
    shown().flatMap((r) => [
      { h: LANE, row: r.id, clips: r.clips },
      ...keyRowsOf(r).map((k) => (typeof k === 'string' ? { h: KEY_ROW } : laneSlotOf(r, k, KEY_ROW))),
    ]);
  const per = () => length() / Math.max(1, width());
  // a clip dragged up or down: the track (track composition) or layer row (layer composition, the row it takes in draw
  // order) under the hand, and how far down its lane is
  const trackAt = (from: string, dy: number): Pick<MoveTo, 'track' | 'dy'> => {
    let y = 0;
    const tops = shown().map((r) => {
      const top = y;
      y += LANE + keyRowsOf(r).length * KEY_ROW;
      return { id: r.id, top, locked: !!r.locked };
    });
    const me = tops.find((t) => t.id === from);
    if (!me) return { track: null, dy: 0 };
    const at = me.top + LANE / 2 + dy;
    const to = tops.findLast((t) => t.top <= at) ?? tops[0]!;
    // a locked track takes nothing: the clip stays on its own (a locked layer's row is still passed: it is not changed)
    return to.id === from || to.locked ? { track: null, dy: 0 } : { track: to.id, dy: to.top - me.top };
  };
  // the row under a point of the lanes, for library items dropped there (timeline-drop.ts)
  const rowAt = (ly: number) => {
    let y = 0;
    for (const r of shown()) {
      y += LANE + keyRowsOf(r).length * KEY_ROW;
      if (ly < y) return { row: r.id, locked: !!r.locked || !!r.layer?.locked };
    }
    return { row: null, locked: false };
  };
  return (
    <If
      when={timelineComposition() && rows()?.rows.length}
      else={<Empty icon="chart-no-axes-gantt" title={tr('timeline.empty_title')} body={tr('timeline.empty_body')} />}
    >
      <View class="flex-1 px-(--space-2) py-(--space-1)" onLayout={(e) => tall.set(e.bounds.size.height)} testID="timeline-panel">
        <View class="flex-row items-stretch pb-(--space-1)">
          <View class="flex-row items-center gap-(--space-1)" style={{ width: headWidth() }}>
            <View class="min-w-0 flex-1">
              <TextField
                value={query()}
                onChange={(v) => query.set(v)}
                icon="search"
                label={tr('timeline.search_layers')}
                placeholder={tr('timeline.search_layers')}
                testID="timeline-search"
              />
            </View>
            {/* the magnet, the play bar's too: drags stop at the playhead, edges, keyframes and whole seconds */}
            <IconButton
              icon="magnet"
              label={snapping() ? tr('timeline.snap_off') : tr('timeline.snap_on')}
              size="sm"
              selected={snapping()}
              onPress={() => setParamsView({ snap: !snapping() })}
              testID="timeline-snap"
            />
            <If when={rows()?.rows.some((r) => r.tsx?.filming)}>
              <CutButtons />
            </If>
            <AddButton />
          </View>
          <View style={{ width: GAP }} />
          <TimeRuler length={length} fps={() => rows()?.fps ?? 30} width={width} x={x} />
        </View>
        <View class="flex-1">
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
                        {keyRowsOf(r).map((k) =>
                          typeof k === 'string' ? <CameraFold row={r} group={k} /> : isUnitsHead(k) ? <UnitsHeader row={r} /> : <KeyHeader row={r} param={k} />,
                        )}
                      </>
                    );
                  }}
                </Each>
              </View>
              <HeaderGap />
              <View
                class="relative flex-1"
                onLayout={(e) => width.set(e.bounds.size.width)}
                ref={(v: ViewRef) => laneDrop.set({ ref: v, at: (lx, ly) => ({ t: lx * (length() / Math.max(1, width())), ...rowAt(ly) }) })}
                testID="timeline-lanes"
              >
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
                        {keyRowsOf(r).map((k) =>
                          typeof k === 'string' ? (
                            <View style={{ height: KEY_ROW }} />
                          ) : isUnitsHead(k) ? (
                            <UnitsLane row={r} x={x} per={per} />
                          ) : (
                            <KeyLane row={r} param={k} x={x} per={per} lanes={lanes} />
                          ),
                        )}
                      </>
                    );
                  }}
                </Each>
                {/* a box being drawn to pick the keyframes inside it, or from a lane's empty space the elements it touches */}
                <If when={drawnBox()}>
                  {(b) => <View class="absolute rounded-(--radius-xs) bg-primary/15" style={{ ...b().at, pointerEvents: 'none' }} testID={b().id} />}
                </If>
                <KeyPopover x={x} />
              </View>
            </View>
          </Scroll>
          {/* the playhead's line down the whole panel, however few rows */}
          <View
            class="absolute top-0 bottom-0 w-px bg-primary"
            style={{ left: headWidth() + GAP + x(playhead()), pointerEvents: 'none' }}
            testID="timeline-playhead"
          />
          {/* where a drag snapped */}
          <If when={snapLine() !== null}>
            <View
              class="absolute top-0 bottom-0 w-px bg-tertiary"
              style={{ left: headWidth() + GAP + x(snapLine() ?? 0), pointerEvents: 'none' }}
              testID="timeline-snap-line"
            />
          </If>
        </View>
        <LaneCurves left={() => headWidth() + GAP} width={width} length={length} room={() => tall() * 0.55} />
      </View>
    </If>
  );
}

/** A row's key on the panel: everything it holds, so a read that answers the same row again (the write's own refresh,
 * then live sync's) keeps its header and lane, and a press under way on them is not lost; a row that changed is drawn
 * anew from what it holds now. */
const rowKey = (r: PanelRow) => JSON.stringify(r);

type Switch = 'off' | 'solo' | 'locked' | 'muted' | 'sync';

/** The kinds of clip that play a source, so Alt-drag slips them. */
const SOURCES = new Set(['video', 'audio', 'composition']);

/** A row's timeline row header: a layer's type icon in its layer label colour (pressed, the eight labels to pick from)
 * or a track's number, its name cut in the middle (pressed twice, renamed in place), and its row switches (a track's
 * also sync: whether ripples and inserts move it). */
function RowHeader(props: { row: PanelRow; slots: () => Slot[] }) {
  const r = props.row;
  const track = !r.layer;
  const w = here();
  const look = () => LOOK[labelOfRow(r)];
  // picked: its name on its label's container; under the pointer, paler; else no colour behind it
  const picked = () => !track && selection()?.layer === r.id;
  const write = (op: string, input: Record<string, unknown>) => {
    const v = rows()?.version;
    return rpc(op, { composition: timelineComposition(), ...input, ...(v ? { base: v } : {}) }, w).then(
      () => w.run(refresh),
      (e: unknown) => w.run(() => tell(String((e as Error)?.message ?? e))),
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
        <IconButton icon={icon} label={label} size="sm" selected={selected} onPress={() => set(k, !now(k))} testID={`timeline-${k}-${r.id}`} />
      </View>
    );
  };
  const blank = <View class="h-8 w-8" />;
  const nameClass = 'text-(length:--type-label-large) leading-(--type-label-large-line) text-foreground';
  const startRename = () => {
    newName.set(track ? (r.name ?? '') : nameOf(r));
    renaming.set(r.id);
  };
  // a track's place, counted from the bottom as the document keeps them (the rows list the top first)
  const trackMenu = (): MenuEntries => {
    const all = (rows()?.rows ?? []).filter((x) => !x.layer);
    const n = all.length;
    const at = n - 1 - all.findIndex((x) => x.id === r.id);
    const name = r.name ?? tr('timeline.track_numbered', { n: at + 1 });
    const gone = () => void write('delete_track', { track: r.id });
    return [
      { type: 'separator' },
      {
        label: tr('timeline.track_add_above'),
        icon: 'plus',
        onSelect: () => void write('add_track', { at: at + 1 }),
        testID: `menu-timeline-add-above-${r.id}`,
      },
      { label: tr('timeline.track_add_below'), icon: 'plus', onSelect: () => void write('add_track', { at }), testID: `menu-timeline-add-below-${r.id}` },
      {
        label: tr('timeline.track_move_up'),
        icon: 'arrow-up',
        disabled: at >= n - 1,
        onSelect: () => void write('move_track', { track: r.id, to: at + 1 }),
        testID: `menu-timeline-move-up-${r.id}`,
      },
      {
        label: tr('timeline.track_move_down'),
        icon: 'arrow-down',
        disabled: at <= 0,
        onSelect: () => void write('move_track', { track: r.id, to: at - 1 }),
        testID: `menu-timeline-move-down-${r.id}`,
      },
      { type: 'separator' },
      {
        label: tr('timeline.track_delete'),
        icon: 'trash',
        destructive: true,
        disabled: n <= 1 || !!r.locked,
        // an empty track goes at once; one that holds anything asks first, saying how much goes with it
        onSelect: r.clips.length
          ? afterYes(
              {
                title: tr('timeline.track_delete_title', { name }),
                body: tr('timeline.track_delete_body', { count: r.clips.length }),
                action: tr('timeline.track_delete'),
              },
              gone,
            )
          : gone,
        testID: `menu-timeline-delete-${r.id}`,
      },
    ];
  };
  // its right-click menu: what a double press and its icon do, for a person who looks for them there
  const menu = (): MenuEntries =>
    r.layer
      ? [
          { label: tr('timeline.rename'), icon: 'pencil-line', onSelect: startRename, testID: `menu-timeline-rename-${r.id}` },
          ...cameraMenu(r),
          { label: tr('timeline.pick_label'), icon: 'palette', onSelect: () => labelling.set(r.id), testID: `menu-timeline-label-${r.id}` },
        ]
      : [{ label: tr('timeline.rename'), icon: 'pencil-line', onSelect: startRename, testID: `menu-timeline-rename-${r.id}` }, ...trackMenu()];
  return (
    <RightMenu items={menu}>
      <View
        class={`flex-row items-center gap-(--space-1) rounded-(--radius-sm) ${r.tsx ? '' : r.layer?.group ? 'pl-(--space-5)' : 'pl-(--space-1)'} ${r.layer?.off || r.off ? 'opacity-60' : ''} ${picked() ? look().fill : track ? '' : look().hover}`}
        // a composition in TSX: a step in for each element it is in (timeline-tree.ts)
        style={r.tsx ? { height: LANE, paddingLeft: 4 + (r.depth ?? 0) * TREE_STEP } : { height: LANE }}
        testID={`timeline-head-row-${r.id}`}
      >
        <If when={!!r.layer} else={<View class="h-6 w-6" />}>
          <IconButton
            icon={opened()[r.id] === 'all' ? 'chevron-down' : 'chevron-right'}
            label={opened()[r.id] === 'all' ? tr('timeline.close_values') : tr('timeline.open_values')}
            size="sm"
            onPress={() => toggleOpen(r.id, 'all', w)}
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
        <If when={labelling() !== r.id}>
          <KeyChip row={r} />
        </If>
        {/* the switches are a layer's (set_layers), in TSX attributes of its element; a TSX row also has its 3D switch and parent */}
        <If when={labelling() !== r.id} else={<View class="h-8" />}>
          <View class="flex-row">
            {val('off') ? sw('off', 'eye-off', tr('timeline.switch_show'), false) : sw('off', 'eye', tr('timeline.switch_hide'), false)}
            {sw('solo', 'circle-dot', tr('timeline.switch_solo'), val('solo'))}
            {sw('locked', 'lock', val('locked') ? tr('timeline.switch_unlock') : tr('timeline.switch_lock'), val('locked'))}
            {track || r.layer?.sound
              ? val('muted')
                ? sw('muted', 'volume-x', tr('timeline.switch_unmute'), false)
                : sw('muted', 'volume-2', tr('timeline.switch_mute'), false)
              : blank}
            {/* a track's sync: whether ripples and inserts move what is on it */}
            <If when={track}>
              {val('sync') ? sw('sync', 'link', tr('timeline.switch_unsync'), false) : sw('sync', 'unlink', tr('timeline.switch_sync'), false)}
            </If>
            <If when={!!r.tsx}>
              <DepthSwitches row={r} />
            </If>
          </View>
        </If>
      </View>
    </RightMenu>
  );
}

type TrackAt = (from: string, dy: number) => Pick<MoveTo, 'track' | 'dy'>;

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
        style={{ height: LANE, zIndex: lifted() ? 10 : 0 }}
        {...props.box}
        testID={`timeline-row-${props.row.id}`}
      >
        <SourceSpans row={props.row} x={props.x} label={(c) => (props.row.layer ? labelOfRow(props.row) : labelOfClip(c))} />
        {props.row.clips.map((c) => (
          <Clip
            filming={props.row.tsx?.filming}
            clip={c}
            label={props.row.layer ? labelOfRow(props.row) : labelOfClip(c)}
            icon={props.row.layer ? null : iconOfClip(c)}
            locked={locked()}
            inline={!!props.row.layer?.inline}
            x={props.x}
            per={props.per}
            trackAt={(dy) => props.trackAt(props.row.id, dy)}
            row={props.row.id}
          />
        ))}
      </View>
    </RightMenu>
  );
}

/** The clip the pointer is over, for its lane's right-click menu. */
const pointed = scoped<string | null>(null);

function Clip(props: {
  filming?: [number, number][];
  clip: RowClip;
  label: Label;
  /** Its kind's icon, drawn before its name on a track, where any kind goes; a layer's row header has it instead. */
  icon: IconName | null;
  locked: boolean;
  inline: boolean;
  x: (t: number) => number;
  per: () => number;
  trackAt: (dy: number) => Pick<MoveTo, 'track' | 'dy'>;
  /** The row (track) it is on. */
  row: string;
}) {
  const c = props.clip;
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
  const grant = (e: GestureResponderEvent) => {
    const r = rows();
    shiftHeld = !!e.modifiers?.shift;
    x0 = inContent(e).pageX;
    y0 = inContent(e).pageY;
    moving = false;
    // Alt on a clip that plays a source slips it: it stays, its source moves under it
    slip =
      r && !props.locked && e.modifiers?.alt && SOURCES.has(c.type)
        ? { composition: timelineComposition(), element: c.element, fps: r.fps, version: r.version }
        : null;
    if (slip) {
      drag = null;
      return;
    }
    drag =
      r && !props.locked
        ? { composition: timelineComposition(), element: c.element, start: c.start, fps: r.fps, version: r.version, tracks: r.layout === 'tracks' }
        : null;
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
    // whole frames, never before the composition's start; with Ctrl/⌘ held it pushes what it lands on later (insert),
    // else it stops against the clip it runs into, never covering one (a gap too small for it: it stays)
    const insert = togglesOne(e.modifiers);
    const to = props.trackAt(dy);
    let at = Math.max(0, c.start + Math.round(by * drag.fps) / drag.fps);
    if (drag.tracks && !insert) {
      const others = (rows()?.rows.find((r) => r.id === (to.track ?? props.row))?.clips ?? []).filter((x) => x.element !== c.element);
      const stop = stopAtNeighbours(at, c.end - c.start, others, drag.fps);
      if (stop === null) return holdMove(drag, { by: 0, track: null, dy: 0 });
      at = stop;
    }
    holdMove(drag, { by: at - c.start, ...to, insert });
  };
  const release = () => {
    if (slip && moving) void dropSlip(slip);
    else if (drag && moving) void dropMove(drag);
    else if (shiftHeld) toggleLayer('', c.element);
    else pickClip(c.element, !!props.filming);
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
  const picked = () => selection()?.layer === c.element;
  const look = () => LOOK[props.label];
  return (
    <View
      class={`absolute top-0 bottom-0 flex-row items-center overflow-hidden rounded-(--radius-xs) px-(--space-2) ${picked() ? look().solid : pointed() === c.element || lit()?.elements.has(c.element) ? look().fill : look().fillSoft} ${lit()?.elements.size && !lit()!.elements.has(c.element) ? 'opacity-40' : ''}`}
      style={{ left: props.x(start()), width: Math.max(2, props.x(end()) - props.x(start())), transform: [{ translateY: held()?.dy ?? 0 }] }}
      onMouseEnter={() => pointed.set(c.element)}
      onMouseLeave={() => pointed() === c.element && pointed.set(null)}
      onStartShouldSetResponder={() => true}
      onResponderGrant={grant}
      onResponderMove={move}
      onResponderRelease={release}
      onResponderTerminate={terminate}
      testID={`timeline-clip-${c.element}`}
    >
      <If when={props.icon}>
        <View class="pr-(--space-1)">
          <Icon name={props.icon!} size={12} tone={picked() ? 'background' : look().onTone} />
        </View>
      </If>
      <MiddleText
        text={c.name ?? layerName(c.element)}
        class={`text-(length:--type-label-small) leading-(--type-label-small-line) ${picked() ? 'font-semibold text-background' : look().on}`}
      />
      <CameraShade clip={c} filming={props.filming} x={props.x} />
      {/* its own sound turned off (set_layers muted): a crossed speaker at its right end */}
      <If when={c.muted}>
        <View class="pl-(--space-1)" accessibilityLabel={tr('timeline.clip_muted')} testID={`timeline-clip-muted-${c.element}`}>
          <Icon name="volume-x" size={12} tone={look().onTone} />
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
      {/* a composition nested inline trims only at its tail (trim_elements) */}
      <If when={!props.locked}>
        <If when={!props.inline}>
          <Grip clip={c} edge="head" per={props.per} />
        </If>
        <Grip clip={c} edge="tail" per={props.per} />
      </If>
    </View>
  );
}

/** A clip's edge, dragged to trim it: the playhead shows the frame at that edge while it is held, and comes back after. */
function Grip(props: { clip: RowClip; edge: 'head' | 'tail'; per: () => number }) {
  const c = props.clip;
  let x0 = 0;
  let at = 0;
  let drag: EdgeDrag | null = null;
  let moments: number[] = [];
  const done = () => {
    if (drag) playhead.set(at);
    drag = null;
    snapLine.set(null);
  };
  const f = () => 1 / (rows()?.fps ?? 30);
  return (
    <View
      class={`absolute top-0 bottom-0 ${props.edge === 'head' ? 'left-0' : 'right-0'} hover:bg-foreground/20`}
      style={{ width: GRIP, cursor: TRIM }}
      onStartShouldSetResponder={() => true}
      onResponderGrant={(e: GestureResponderEvent) => {
        const r = rows();
        if (!r) return;
        x0 = inContent(e).pageX;
        at = playhead();
        drag = {
          composition: timelineComposition(),
          element: c.element,
          edge: props.edge,
          at: props.edge === 'head' ? c.start : c.end,
          fps: r.fps,
          version: r.version,
        };
        // the playhead as it was (the drag moves it to the edge) and the other clips' edges
        moments = panelMoments({ playhead: at, skipClip: c.element });
      }}
      onResponderMove={(e: GestureResponderEvent) => {
        if (!drag) return;
        const raw = drag.at + (inContent(e).pageX - x0) * props.per();
        // caught by a moment near it, else on whole frames; never shorter than one
        const near = snapNear(raw, moments, SNAP_PX * props.per());
        snapLine.set(near);
        const snapped = Math.round((near ?? raw) * drag.fps) / drag.fps;
        const to = props.edge === 'head' ? Math.max(0, Math.min(c.end - f(), snapped)) : Math.max(c.start + f(), snapped);
        holdEdge(drag, to);
      }}
      onResponderRelease={() => {
        if (drag) void dropEdge(drag);
        done();
      }}
      onResponderTerminate={() => {
        if (drag) cancelEdge(drag);
        done();
      }}
      testID={`timeline-${props.edge}-${c.element}`}
    />
  );
}
