// Moving time in the preview: the play bar under the frame (with the row of what was said over its track, and how
// time moves in its hint), and on the empty space around the frame a sideways drag, or a tap that plays and pauses.
import { computed, signal, Text, View, type GestureResponderEvent, type PinchEvent, type WheelEvent } from 'nsh';
import { t as tr } from 'nsh/i18n';
import { Hint } from '../ui/button';
import { Slider } from '../ui/scrub';
import { inContent } from '../ui/zoom';
import { dragCursor } from '../ui/cursors';
import { bind } from '../scope';
import { barWheel, isWhole, keep, panBy, pinchView, sameSpan, shownView, timeSpeed, type Span, type TimeZoom } from './time-view';
import { TOUCH } from '../ui/touch';
import { spot, type Drag } from '../ui/spot';
import { RangeBand } from './tab-range-header';
import { activeTab, composition, playhead, playing, stamp } from '../store';
import { onFrame, previewTime, type TimeSource } from './time-source';
import { layerSpan } from './layer-focus';
import { Ticks } from './playbar-ticks';
import { KeyRow, SNAP_PX } from './param-keys';
import { KeyChipLine } from './param-chips';
import { snapTo } from './params';
import { bakedRanges, bakeView } from './bake-status';
import { bakingRanges } from './bake-buffer';
import { changedRanges } from './compare';
import { TrimBar } from './crop-trim';
import { END, NoteSpanBar, noteSpan, onNoteBar, START } from './time-chips';
import { VisibilityBadge } from './visibility';
import { OthersOnBar } from './presence-stage';

/** The playhead's bar under the preview, drawn as the card's range slider is (M3 Expressive): a thick track cut around a
 * line handle, played time on the primary colour before it. A press anywhere on its row jumps there; held and dragged,
 * wherever it went down, it moves the playhead by the pointer's travel (a swipe across the bar is the whole film). Over
 * the track, a row of icons for each comment and good / bad mark where it was said (`Ticks`); in an element's tab, a row
 * of its keyframes directly above the track (`KeyRow`), and dragging time stops at one near the pointer (`snapTo`); in compare mode, the stretches
 * the version changed are lit; under it, a picked composition element's stretch with a handle at each end trims it
 * (`TrimBar`); on the track ahead of the playhead, a lighter tone where the seconds are baked and play at the film's rate,
 * as a video player shows what it has buffered (`buffered`, bake-preview.ts). The preview's own (`badge`) carries the what-is-hidden
 * chip above its right end (visibility.tsx). It is a line of its own under the frame, as wide as the preview, over the
 * row of controls; rows of moments over the track (keyframes, then what was said) stack above it, growing the bar
 * upward, and never move the track or the controls under it. */
/** Where the preview's own bar runs, in the column of rows under the frame (its left edge and width, points), and the
 * composition's length (seconds): what lines up with it under it (the curve area, curve-area.tsx) reads it. */
export const trackBox = signal({ x: 0, w: 0, d: 1 });
/** The stretch the bar runs over: a layer's tab its element's, else the whole composition (`d` seconds). */
export const barFrom = () => layerSpan()?.from ?? 0;
export const barEnd = (d: number) => Math.max((layerSpan()?.to ?? d) - 1 / previewTime.fps(), barFrom() + 0.01);
/** The bar's whole stretch: a layer's tab its element's, else the composition's. */
const fullRange = (d: number): Span => ({ from: barFrom(), to: barEnd(d) });
/** The window the bar was zoomed to by hand (time-view.ts), or none: the whole stretch. What a person only looks at,
 * so it stays on this device and in no project file. */
export const timeZoom = signal<TimeZoom | null>(null);
/** The window of time the preview's bar and what lines up with it (the keyframe row, the curve area) show, on the
 * composition's clock: the whole stretch, or what a zoom narrowed it to (turning page by page after a playhead that
 * moves on past it, time-view.ts shownView). Everything drawn along the bar draws only what falls inside it (and a
 * margin), so what is outside costs nothing. */
export const viewRange = () => shownView(timeZoom(), fullRange(trackBox().d), playhead());
/** Sets the window by hand (the wheel, a pinch, the scroll bar under the bar). */
const setView = (view: Span, d: number) => timeZoom.set(keep(view, fullRange(d), playhead()));
/** The preview bar's whole stretch, and its window set from what lines up with it (the curve area's wheel and hand). */
export const timeFull = () => fullRange(trackBox().d);
export const setTimeView = (view: Span) => setView(view, trackBox().d);

export function PlayBar(props: { d: number; onDown?: () => void; badge?: boolean }) {
  const height = signal(0);
  const width = signal(0);
  // a layer's tab: the bar runs over its element's stretch only; zoomed in, over the window shown (time-view.ts)
  const full = () => fullRange(props.d);
  // Only a change of window moves the keyframes along the bar. Playback within it moves the playhead alone.
  const view = computed(
    () => {
      const zoom = timeZoom();
      return zoom ? shownView(zoom, full(), playhead()) : full();
    },
    { equals: sameSpan },
  );
  const from = () => view().from;
  const end = () => view().to;
  const frame = (t: number) => onFrame(t, props.d, previewTime.fps());
  // the wheel and a pinch anywhere on the bar's column zoom it about the pointer, and move along it zoomed in; zoomed
  // out a sideways swipe still scrubs (time-view.ts barWheel)
  const wheel = bind((e: WheelEvent) => {
    const r = barWheel(e, view(), full(), playhead(), e.position.x, width(), previewTime.fps());
    if (!r) return;
    if ('view' in r) return setView(r.view, props.d);
    playing.set(false);
    playhead.set(frame(r.t));
  });
  const pinch = bind((e: PinchEvent) => {
    if (e.phase !== 'end') setView(pinchView(view(), full(), e.delta, e.position.x, width()), props.d);
  });
  return (
    // the bar is a column with the track at its foot: rows that mark moments on the track stack above it, nearest
    // first (the keyframes, then what was said), each only when it has something, as wide as the track so a moment
    // stands over its time: a row goes here, before the track's row, takes `from` and `to` and lays its marks out on
    // its own width, as KeyRow does
    <View
      class="min-w-0 flex-1 justify-end gap-(--space-3)"
      onWheel={wheel}
      onPinch={pinch}
      onLayout={(e) => {
        height.set(e.bounds.size.height);
        // the preview's own bar says where it is, so the curve area under it lines its time up with the track
        if (props.badge) trackBox.set({ x: e.bounds.origin.x, w: e.bounds.size.width, d: props.d });
      }}
    >
      {/* the rows over the track, top to bottom: what was said (playbar-ticks.tsx), then an element's tab's values with
      keyframes as chips in a line that scrolls sideways and its keyframes, one diamond per moment (param-keys.tsx), then
      the track */}
      <Ticks from={from()} to={end()} />
      <KeyChipLine />
      <KeyRow from={from()} to={end()} />
      {/* how time moves in the preview, on a pause over the bar */}
      <View
        ref={spot('playbar-row')}
        class="h-10 flex-row items-center"
        tooltip={<Hint>{tr('preview.time_hint')}</Hint>}
        onLayout={(e) => width.set(e.bounds.size.width)}
      >
        <If when={props.badge && !layerSpan() && !activeTab()?.compare && (activeTab()?.kind === 'composition' || activeTab()?.kind === 'tsx')}>
          <RangeBand from={from()} to={end()} width={width()} fps={previewTime.fps()} />
        </If>
        <Slider
          value={Math.max(full().from, Math.min(playhead(), full().to))}
          min={from()}
          max={end()}
          step={1 / previewTime.fps()}
          // Alt drags time slowly, for an exact frame, Shift quickly (time-view.ts)
          speed={timeSpeed}
          onStart={() => {
            props.onDown?.();
            playing.set(false);
          }}
          // near a keyframe of an element's tab, time stops on it (while snapping is on)
          onChange={(t) => playhead.set(frame(snapTo(t, (SNAP_PX * (end() - from())) / Math.max(1, width()))))}
          label={tr('preview.time')}
          text={stamp(playhead())}
          time
          size="lg"
          ranges={changedRanges()}
          // the baked seconds, so how far ahead the preview is ready shows as it plays
          buffered={bakeView().frameParts ? undefined : bakedRanges(bakeView(), composition())}
          frameCoverage={bakeView().frameParts ? bakedRanges(bakeView(), composition()) : undefined}
          // what a bake, then play has baked so far, growing in the accent colour until it plays (bake-buffer.ts)
          making={bakingRanges()}
          testID="playbar"
          handleTestID="playbar-handle"
          // a layer's tab plays its element's stretch over and over: the bar glides there too
          playing={playing()}
        />
        <TrimBar from={from()} to={end()} />
        {/* the selection toolbar's start and end: handles of their own on the track, each dragged along (time-chips.tsx) */}
        <If when={props.badge}>
          <NoteSpanBar from={from()} to={end()} />
        </If>
        {/* where the others on this composition stopped their playheads (presence-stage.tsx) */}
        <OthersOnBar from={from()} to={end()} width={width()} />
      </View>
      {/* Keep the frame's room and its fitted bake resolution as the zoom controls appear and disappear. */}
      <View class="h-5">
        <If when={!isWhole(view(), full())}>
          <ZoomRow view={view()} full={full()} note={props.badge ? noteSpan() : null} onView={(v) => setView(v, props.d)} />
        </If>
      </View>
      {/* the preview's play bar: what this tab hides or shows alone, floating over its right end, above any row */}
      <If when={props.badge}>
        <VisibilityBadge height={height()} />
      </If>
    </View>
  );
}

/** Under the zoomed bar: the time at its left end and at its right (each only where the bar cuts the stretch there:
 * not at its real start or end), and between them a scroll bar whose pill is the window, as long as the share of the
 * stretch it shows. The pill dragged moves the window; a press on the bar beside it centres the window there. */
function ZoomRow(props: { view: Span; full: Span; note: Span | null; onView: (v: Span) => void }) {
  const width = signal(0);
  const whole = () => props.full.to - props.full.from || 1;
  const span = () => props.view.to - props.view.from;
  const pillW = () => Math.max(PILL_MIN, (span() / whole()) * width());
  const pillX = () => ((props.view.from - props.full.from) / Math.max(1e-9, whole() - span())) * Math.max(0, width() - pillW());
  // The whole track is the clock. The enlarged hit target of a very short window never shifts a time mark.
  const markX = (t: number) => Math.max(0, Math.min(width() - 4, ((t - props.full.from) / whole()) * width() - 2));
  const mark = 'absolute h-4 w-1 rounded-(--radius-full)';
  // a drag moves the window by the pointer's travel, in the bar's scale; a press off the pill centres it there first
  let x0 = 0,
    from0 = 0;
  const held = signal(false);
  const placeAt = (x: number) => {
    const t = props.full.from + (x / Math.max(1, width())) * whole();
    props.onView(panBy(props.view, props.full, t - (props.view.from + props.view.to) / 2));
  };
  const timeChip = (t: number, testID: string) => (
    <View class="rounded-(--radius-sm) bg-surface-container-high px-(--space-2)" testID={testID}>
      <Text class="tabular-nums text-(length:--type-label-small) leading-(--type-label-small-line) text-muted-foreground">{stamp(t)}</Text>
    </View>
  );
  return (
    <View class="h-5 flex-row items-center gap-(--space-2)" testID="playbar-zoom">
      <View class="min-w-14 items-start">
        <If when={props.view.from > props.full.from + 1e-3}>{timeChip(props.view.from, 'playbar-zoom-from')}</If>
      </View>
      <View
        class="h-5 min-w-0 flex-1 justify-center"
        onLayout={(e) => width.set(e.bounds.size.width)}
        style={{ cursor: dragCursor(held()) }}
        onStartShouldSetResponder={() => true}
        onResponderGrant={(e: GestureResponderEvent) => {
          held.set(true);
          if (e.locationX < pillX() || e.locationX > pillX() + pillW()) placeAt(e.locationX);
          x0 = inContent(e).pageX;
          from0 = props.view.from;
        }}
        onResponderMove={(e: GestureResponderEvent) => {
          const dt = ((inContent(e).pageX - x0) / Math.max(1, width() - pillW())) * (whole() - span());
          props.onView(panBy({ from: from0, to: from0 + span() }, props.full, dt));
        }}
        onResponderRelease={() => held.set(false)}
        onResponderTerminate={() => held.set(false)}
        accessibilityLabel={tr('preview.time_zoom_bar')}
        testID="playbar-zoom-bar"
      >
        <View class="h-1.5 rounded-(--radius-full) bg-surface-container-highest" />
        <View
          class={`absolute h-1.5 rounded-(--radius-full) ${held() ? 'bg-primary/50' : 'bg-outline'}`}
          style={{ left: pillX(), width: pillW(), pointerEvents: 'none' }}
          testID="playbar-zoom-pill"
        />
        <View class={`${mark} bg-primary`} style={{ left: markX(playhead()), pointerEvents: 'none' }} testID="playbar-zoom-playhead" />
        <If when={props.note && onNoteBar(props.note.from, props.full.from, props.full.to)}>
          <View class={`${mark} ${START.solid}`} style={{ left: markX(props.note!.from), pointerEvents: 'none' }} testID="playbar-zoom-start" />
        </If>
        <If when={props.note && props.note.to > props.note.from && onNoteBar(props.note.to, props.full.from, props.full.to)}>
          <View class={`${mark} ${END.solid}`} style={{ left: markX(props.note!.to), pointerEvents: 'none' }} testID="playbar-zoom-end" />
        </If>
      </View>
      <View class="min-w-14 items-end">
        <If when={props.view.to < props.full.to - 1e-3}>{timeChip(props.view.to, 'playbar-zoom-to')}</If>
      </View>
    </View>
  );
}
/** The pill's least length (points), so a window deep in a long film can still be taken hold of. */
const PILL_MIN = 24;

/** How far (points) and how long (ms) a press around the frame may go before it is a drag rather than a tap: a finger
 * wanders further than a mouse. */
const TAP_SLOP = TOUCH ? 10 : 6;
const TAP_MS = 500;

/** The empty space around the frame: a tap plays or pauses, as the play button does; a sideways drag moves time, from
 * where the playhead was when it went down: across `width` points is the whole film (the wheel's rule, wheel-scrub.ts),
 * on whole frames, and playing stops. A press is a drag once it travels past `TAP_SLOP`, and a tap only when it lets go
 * before that and within `TAP_MS`. Vertical travel moves no time. `onDown` hears the press go down. `time` is what it
 * moves: the preview's playhead, or a Marketplace item's own clock (market-player.tsx). */
export function dragTime(width: () => number, on: () => boolean, onDown?: () => void, time: TimeSource = previewTime) {
  const held = signal(false);
  let x0 = 0,
    y0 = 0,
    t0 = 0,
    at = 0,
    px = 0,
    t = 0,
    scrubbing = false;
  const grant = (e: { pageX: number; pageY: number }) => {
    onDown?.();
    ({ pageX: x0, pageY: y0 } = inContent(e));
    t0 = time.at();
    at = Date.now();
    scrubbing = false;
    held.set(true);
  };
  const move = (e: { pageX: number; pageY: number; modifiers?: { shift?: boolean; alt?: boolean } }) => {
    const p = inContent(e);
    if (!scrubbing && Math.hypot(p.pageX - x0, p.pageY - y0) <= TAP_SLOP) return;
    if (!scrubbing) {
      time.play(false);
      px = x0;
      t = t0;
    }
    scrubbing = true;
    // the travel since the last move, at the speed the keys held give (Alt slow, Shift fast: time-view.ts)
    t = Math.max(0, Math.min(time.length(), t + ((p.pageX - px) / Math.max(1, width())) * time.length() * timeSpeed(e.modifiers)));
    px = p.pageX;
    time.seek(onFrame(t, time.length(), time.fps()));
  };
  const release = () => {
    held.set(false);
    if (!scrubbing && Date.now() - at <= TAP_MS) time.play(!time.playing());
  };
  /** The same handlers for the guide's pointer (ui/spot.ts). */
  const drag: Drag = { grant, move, release };
  return {
    held,
    drag,
    props: {
      onStartShouldSetResponder: () => on(),
      onResponderGrant: (e: GestureResponderEvent) => grant(e),
      onResponderMove: (e: GestureResponderEvent) => move(e),
      onResponderRelease: release,
      onResponderTerminate: () => held.set(false),
    },
  };
}
