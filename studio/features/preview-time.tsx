// Moving time in the preview: the play bar under the frame (with the row of what was said over its track, and how
// time moves in its hint), and on the empty space around the frame a sideways drag, or a tap that plays and pauses.
import { signal, View, type GestureResponderEvent } from 'nsh';
import { t as tr } from 'nsh/i18n';
import { Hint } from '../ui/button';
import { Slider } from '../ui/scrub';
import { inContent } from '../ui/zoom';
import { TOUCH } from '../ui/touch';
import { spot, type Drag } from '../ui/spot';
import { composition, playhead, playing, stamp } from '../store';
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
export const barEnd = (d: number) => Math.max((layerSpan()?.to ?? d) - 1 / 30, barFrom() + 0.01);
/** The window of time the preview's bar and what lines up with it (the keyframe row, the curve area) show, on the
 * composition's clock. Its widest is the bar's whole stretch, which is all it is for now: a zoom narrows it, and
 * everything drawn along the bar draws only what falls inside it (and a margin), so what is outside costs nothing. */
export const viewRange = () => ({ from: barFrom(), to: barEnd(trackBox().d) });

export function PlayBar(props: { d: number; onDown?: () => void; badge?: boolean }) {
  const height = signal(0);
  const width = signal(0);
  // a layer's tab: the bar runs over its element's stretch only
  const from = barFrom;
  const end = () => barEnd(props.d);
  const frame = (t: number) => Math.round(t * 30) / 30;
  return (
    // the bar is a column with the track at its foot: rows that mark moments on the track stack above it, nearest
    // first (the keyframes, then what was said), each only when it has something, as wide as the track so a moment
    // stands over its time: a row goes here, before the track's row, takes `from` and `to` and lays its marks out on
    // its own width, as KeyRow does
    <View
      class="min-w-0 flex-1 justify-end gap-(--space-1)"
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
        <Slider
          value={Math.max(from(), Math.min(playhead(), end()))}
          min={from()}
          max={end()}
          step={1 / 30}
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
          // compare mode: where the version looked at changed something lights up on the bar
          ranges={changedRanges()}
          // the baked seconds, so how far ahead the preview is ready shows as it plays
          buffered={bakedRanges(bakeView(), composition())}
          // what a bake, then play has baked so far, growing in the accent colour until it plays (bake-buffer.ts)
          making={bakingRanges()}
          testID="playbar"
          handleTestID="playbar-handle"
          // a layer's tab plays its element's stretch over and over: the bar glides there too
          playing={playing()}
        />
        <TrimBar from={from()} to={end()} />
        {/* where the others on this composition stopped their playheads (presence-stage.tsx) */}
        <OthersOnBar from={from()} to={end()} width={width()} />
      </View>
      {/* the preview's play bar: what this tab hides or shows alone, floating over its right end, above any row */}
      <If when={props.badge}>
        <VisibilityBadge height={height()} />
      </If>
    </View>
  );
}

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
    scrubbing = false;
  const grant = (e: { pageX: number; pageY: number }) => {
    onDown?.();
    ({ pageX: x0, pageY: y0 } = inContent(e));
    t0 = time.at();
    at = Date.now();
    scrubbing = false;
    held.set(true);
  };
  const move = (e: { pageX: number; pageY: number }) => {
    const p = inContent(e);
    if (!scrubbing && Math.hypot(p.pageX - x0, p.pageY - y0) <= TAP_SLOP) return;
    if (!scrubbing) time.play(false);
    scrubbing = true;
    time.seek(onFrame(t0 + ((p.pageX - x0) / Math.max(1, width())) * time.length(), time.length(), time.fps()));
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
