// Moving time in the preview: the play bar under the frame (with the ticks of what was said over it, and how time
// moves in its hint) and a sideways drag on the empty space around the frame.
import { signal, View, type GestureResponderEvent } from 'nsh';
import { t as tr } from 'nsh/i18n';
import { Hint } from '../ui/button';
import { Slider } from '../ui/scrub';
import { inContent } from '../ui/zoom';
import { duration, playhead, playing, stamp, timeline } from '../store';
import { layerSpan } from './layer-focus';
import { Ticks } from './playbar-ticks';
import { changedRanges } from './compare';

/** The playhead's bar under the preview, drawn as the card's range slider is (M3 Expressive): a thick track cut around a
 * line handle, played time on the primary colour before it. A press anywhere on its row jumps there; held and dragged,
 * wherever it went down, it moves the playhead by the pointer's travel (a swipe across the bar is the whole film). Over
 * the track, a tick marks each comment and good / bad mark where it was said (`Ticks`); in a compare tab, the stretches
 * the version changed are lit. */
export function PlayBar(props: { d: number; onDown?: () => void }) {
  // a layer's tab: the bar runs over its element's stretch only
  const from = () => layerSpan()?.from ?? 0;
  const end = () => Math.max((layerSpan()?.to ?? props.d) - 1 / 30, from() + 0.01);
  const frame = (t: number) => Math.round(t * 30) / 30;
  return (
    // how time moves in the preview, on a pause over the bar
    <View class="min-w-0 flex-1 flex-row items-center" tooltip={<Hint>{tr('preview.time_hint')}</Hint>}>
      <Slider
        value={Math.max(from(), Math.min(playhead(), end()))}
        min={from()}
        max={end()}
        step={1 / 30}
        onStart={() => {
          props.onDown?.();
          playing.set(false);
        }}
        onChange={(t) => playhead.set(frame(t))}
        label={tr('preview.time')}
        text={stamp(playhead())}
        time
        size="lg"
        // a compare tab: where the version looked at changed something lights up on the bar
        ranges={changedRanges()}
        testID="playbar"
        handleTestID="playbar-handle"
      />
      <Ticks from={from()} to={end()} />
    </View>
  );
}

/** A sideways drag that moves time, from where the playhead was when it went down: across `width` points is the whole
 * film (the wheel's rule, wheel-scrub.ts), on whole frames; playing stops. Vertical travel is ignored. `onDown` hears
 * the press go down. */
export function dragTime(width: () => number, on: () => boolean, onDown?: () => void) {
  const held = signal(false);
  let x0 = 0,
    t0 = 0;
  const fps = () => timeline()?.fps ?? 30;
  return {
    held,
    props: {
      onStartShouldSetResponder: () => on(),
      onResponderGrant: (e: GestureResponderEvent) => {
        onDown?.();
        x0 = inContent(e).pageX;
        t0 = playhead();
        playing.set(false);
        held.set(true);
      },
      onResponderMove: (e: GestureResponderEvent) => {
        const t = t0 + ((inContent(e).pageX - x0) / Math.max(1, width())) * duration();
        playhead.set(Math.round(Math.max(0, Math.min(duration(), t)) * fps()) / fps());
      },
      onResponderRelease: () => held.set(false),
      onResponderTerminate: () => held.set(false),
    },
  };
}
