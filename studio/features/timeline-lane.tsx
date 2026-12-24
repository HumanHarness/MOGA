// A row's lane on the timeline panel and its clips. A lane and a clip are kept while their row and element are: what
// changed in them is drawn in place, so a press under way on a clip (a drag, #2457) is not taken away when the rows are
// read again.
import { signal, Text, untracked, View, type GestureResponderEvent } from 'nsh';
import { t as tr } from 'nsh/i18n';
import type { RowClip, TimelineRow } from '../../core/timeline-edit-rpc.ts';
import { here, scoped } from '../scope';
import { playhead, selection, timelineComposition, moveTarget } from '../store';
import { Icon } from '../ui/icon';
import type { IconName } from '../ui/icons';
import { LOOK, type Look } from '../ui/labels';
import { RightMenu } from '../ui/menu';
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
  aheadOf,
  holdMove,
  holdSlip,
  moveBy,
  moveDraft,
  slipDraft,
  type MoveDrag,
  type MoveTo,
  type SlipDrag,
} from './held-timing';
import { clipWords, iconOfClip, iconOfRow, isFolder, labelOfClip, lookOfRow } from './timeline-looks';
import { toggleOpen } from './timeline-keys';
import { laneBoxGesture } from './timeline-lane-box';
import { pickedClip, rows } from './timeline-rows';
import './timeline-follow';
import { ClipKeyChip } from './timeline-clip-keys';
import { laneHeight } from './timeline-track-height';
import { ClipGrips } from './timeline-grip';
import { clipPress } from './timeline-clip-press';
import { clipHalves, landing, type Half } from './timeline-halves';
import { pickedTrack } from './timeline-track-pick';
import { panelMoments, snapLine } from './timeline-snapping';
import { SNAP_PX, snapNear, stopAtNeighbours } from './timeline-snap';
import { pickClip, CameraShade } from './timeline-depth';
import { clipMenu } from './timeline-clip-menu';
import { query } from './timeline-header';
import { FolderStripes, LaneTrack, ROW_GAP } from './timeline-folder';
import { magneticOn } from './timeline-gaps';
import { layerName } from './labels';
import { pressWithTool, toolCursor, toolNow, type Tool } from './timeline-tools';
import { GapMark } from './timeline-gap-mark';
import { DRAG_PX } from './param-looks';
import { SourceSpans } from './timeline-source';
import { HoldSpans } from './timeline-hold';
import { ClipName, ClipStills } from './timeline-stills';
import { ClipWave } from './timeline-wave';
import { ClipBody, faceOf } from './timeline-clip-face';
import { lit } from './feedback-lit';
import { scrollPx } from './timeline-view';

/** How much of a clip its icon and name keep when it starts left of the stretch shown (px). */
const LABEL_KEEP = 64;

/** The kinds of clip that play a source, so Alt-drag slips them. */
const SOURCES = new Set(['video', 'audio', 'composition']);

type TrackAt = (from: string, dy: number) => Pick<MoveTo, 'track' | 'dy' | 'newTrack' | 'line'>;

export function Lane(props: { row: TimelineRow; x: (t: number) => number; per: () => number; trackAt: TrackAt; box: ReturnType<typeof laneBoxGesture> }) {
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
        {/* what is drawn along the lane behind its clips, drawn anew when its row changed */}
        <Each of={[props.row]} key={(r: TimelineRow) => JSON.stringify(r)}>
          {(same: () => TimelineRow) => {
            const row = untracked(same);
            return (
              <>
                <SourceSpans row={row} x={props.x} look={(c) => (row.layer ? lookOfRow(row) : LOOK[labelOfClip(c)])} />
                <GapMark row={row} x={props.x} />
              </>
            );
          }}
        </Each>
        {/* each clip kept while its element is on this row, so a press under way on it is not taken away */}
        <Each of={props.row.clips} key={(c: RowClip) => c.element}>
          {(c: () => RowClip) => (
            <Clip
              filming={props.row.tsx?.filming}
              clip={c()}
              look={props.row.layer ? lookOfRow(props.row) : LOOK[labelOfClip(c())]}
              folder={isFolder(props.row) ? props.row : null}
              icon={props.row.layer ? iconOfRow(props.row) : iconOfClip(c())}
              locked={locked()}
              inline={!!props.row.layer?.inline}
              x={props.x}
              per={props.per}
              trackAt={(dy) => props.trackAt(props.row.id, dy)}
              row={props.row.id}
              track={props.row.layer ? undefined : props.row}
              lane={props.row.layer ? undefined : laneHeight(props.row)}
            />
          )}
        </Each>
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
  track?: TimelineRow;
  /** On a track: its lane's height (px), for its title strip and what shows under it (timeline-clip-face.tsx). */
  lane?: number;
}) {
  /** The clip as the rows have it now: it is kept while its element is on the row (Lane). */
  const c = () => props.clip;
  const w = here();
  /** How far the clip is drawn over (and down) while its body is dragged. */
  const held = () => {
    const m = moveDraft();
    return m?.element === c().element || m?.members?.includes(c().element) ? m : null;
  };
  const shift = () => (held() ? moveBy() : 0);
  const start = () => {
    const d = edgeDraft();
    return (d?.element === c().element && d.edge === 'head' ? d.at : c().start) + shift();
  };
  const end = () => {
    const d = edgeDraft();
    return (d?.element === c().element && d.edge === 'tail' ? d.at : c().end) + shift();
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
    return s?.element === c().element ? s.by : null;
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
      r && !props.locked && (e.modifiers?.alt || toolNow() === 'slip') && SOURCES.has(c().type)
        ? { composition: timelineComposition(), element: c().element, fps: r.fps, version: r.version }
        : null;
    if (slip || tooled) {
      drag = null;
      return;
    }
    const target = r && !props.locked ? moveTarget(timelineComposition()) : null;
    // taken again before the rows have its last move: it goes on from where that one was let go (#2457)
    const ahead = aheadOf(c().element, w);
    drag = r && target ? { ...target, element: c().element, start: c().start, fps: r.fps, version: r.version, tracks: r.layout === 'tracks', ahead } : null;
    moments = drag ? panelMoments({ playhead: playhead(), skipClip: c().element }) : [];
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
    // the rows read again under the hand: it goes on from where they have it now, against their version
    const r = rows();
    if (r && r.version !== drag.version) Object.assign(drag, { start: c().start, version: r.version, ahead: aheadOf(c().element, w) });
    const dx = inContent(e).pageX - x0;
    const pulled = inContent(e).pageY - y0;
    if (!moving && Math.abs(dx) < DRAG_PX && Math.abs(pulled) < DRAG_PX) return;
    moving = true;
    const dy = pulled + (drag.ahead?.to.dy ?? 0);
    const raw = dx * props.per() + (drag.ahead?.to.by ?? 0);
    const reach = SNAP_PX * props.per();
    const head = snapNear(c().start + raw, moments, reach);
    const tail = snapNear(c().end + raw, moments, reach);
    const by =
      head !== null && (tail === null || Math.abs(head - c().start - raw) <= Math.abs(tail - c().end - raw))
        ? head - c().start
        : tail !== null
          ? tail - c().end
          : raw;
    snapLine.set(head !== null && by === head - c().start ? head : tail !== null && by === tail - c().end ? tail : null);
    // whole frames, never before the composition's start; Ctrl/⌘ inserts, the upper half (timeline-halves.tsx) overwrites,
    // else it stops against the clip it runs into, never covering one (a gap too small for it: it stays)
    const to = props.trackAt(dy);
    // onto a new track: it is empty, so nothing stops it; off the magnetic main track, the gap it leaves closes
    if (to.newTrack !== undefined)
      return holdMove(drag, {
        by: Math.max(0, c().start + Math.round(by * drag.fps) / drag.fps) - c().start,
        ...to,
        ...(magneticOn(props.row) ? { ripple: true } : {}),
      });
    // with the magnetic main track on, what lands on track 1 always inserts (timeline-gaps.ts)
    const { half, insert } = landing(drag.tracks ? pressed : null, togglesOne(e.modifiers), drag.tracks && magneticOn(to.track ?? props.row));
    let at = Math.max(0, c().start + Math.round(by * drag.fps) / drag.fps);
    if (drag.tracks && !insert && half !== 'over') {
      const others = (rows()?.rows.find((r) => r.id === (to.track ?? props.row))?.clips ?? []).filter((x) => x.element !== c().element);
      const stop = stopAtNeighbours(at, c().end - c().start, others, drag.fps);
      if (stop === null) return holdMove(drag, { by: 0, track: null, dy: 0 });
      at = stop;
    }
    // the gap it leaves closes only on the magnetic main track; elsewhere it stays, and no other track moves (#2461)
    holdMove(drag, { by: at - c().start, ...to, insert, overwrite: half === 'over', ripple: drag.tracks && magneticOn(props.row) });
  };
  const release = () => {
    if (tooled) pressWithTool(tooled.tool, c().element, props.row, tooled.at, shiftHeld, w);
    else if (slip && moving) void dropSlip(slip);
    else if (drag && moving) void dropMove(drag);
    else if (shiftHeld) toggleLayer('', c().element);
    else {
      pickClip(c().element, !!props.filming);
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
  const press = clipPress({ grant, move, release, terminate });
  const picked = () => pickedClip(selection()?.layer, props.row, c().element);
  const look = () => props.look;
  // dimmed: an agent's change lights others, a search on a track composition misses it (§7.8), or it is hidden alone
  const dimmed = () => (lit()?.elements.size && !lit()!.elements.has(c().element)) || missed(c()) || c().off;
  // on a track: a strip of its colour along its top with its name, and its stills, picture or words under it
  const face = () => (props.lane === undefined ? null : faceOf(props.lane));
  const fill = () => (picked() ? look().solid : pointed() === c().element || lit()?.elements.has(c().element) ? look().fill : look().fillSoft);
  const name = (c: RowClip) => (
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
      onMouseEnter={() => pointed.set(c().element)}
      onMouseLeave={() => pointed() === c().element && pointed.set(null)}
      onStartShouldSetResponder={() => true}
      onResponderGrant={press.grant}
      onResponderMove={press.move}
      onResponderRelease={press.release}
      onResponderTerminate={press.terminate}
      accessibilityLabel={clipWords(c(), props.track)}
      accessibilityState={{ selected: picked() }}
      testID={`timeline-clip-${c().element}`}
    >
      {/* drawn anew from the clip when it changed; the view above, which holds the press, stays, as do its grips below */}
      <Each of={[c()]} key={(x: RowClip) => JSON.stringify(x)}>
        {(same: () => RowClip) => {
          const c = untracked(same);
          return (
            <>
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
                    {name(c)}
                  </>
                }
              >
                {(f) => (
                  <>
                    <View class={`flex-row items-center px-(--space-2) ${fill()}`} style={{ height: f().head }} testID={`timeline-clip-head-${c.element}`}>
                      {name(c)}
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
              <If when={props.folder}>{(f) => <FolderStripes folder={f()} x={props.x} from={c.start} />}</If>
            </>
          );
        }}
      </Each>
      {/* its halves and edges hold presses too, so they stay with the view while the clip changes under them (#2457) */}
      <If when={!props.locked}>
        <ClipGrips clip={c()} per={props.per} inline={props.inline} halves={clipHalves(props.lane, !!props.folder)} press={press} />
      </If>
      {/* a track's keyed clip's keyframe count, at its bottom right: over its halves, which would take its press (#2700) */}
      <If when={props.track}>{(t) => <ClipKeyChip clip={c()} track={t()} width={props.x(end()) - props.x(start())} />}</If>
    </View>
  );
}
