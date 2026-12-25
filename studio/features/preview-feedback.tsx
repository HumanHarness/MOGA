// The range bar the selection toolbar is made of: the stretch a piece of feedback is about, by frames. Split from
// preview.tsx.
import { TOUCH } from '../ui/touch';
import { spot } from '../ui/spot';
import { inContent } from '../ui/zoom';
import { scrubCursor } from '../ui/cursors';
import { signal, Text, View } from 'nsh';
import { Hint } from '../ui/button';
import { duration } from '../store';
import { frameRate } from './frame-rate';
import { life, setEnd, span } from './feedback';
import { t as tr } from 'nsh/i18n';
import { bind } from '../scope';

/** The stretch a piece of feedback is about, chosen on the card itself (there may be no timeline on screen): the film
 * as a track, the picked elements' time on it as a band, and an M3 range slider's two handles, each with its time
 * over it. Dragging a handle moves that end and the preview with it, so it lands where the problem starts or stops:
 * by frames; held with Shift, by whole seconds; held with Option (Alt), eight times finer, still by frames. From a
 * moment, the drag's direction says which end it pulls out; a press on the track moves the nearer end there. The
 * keys do the same to the playhead (arrows a frame, Shift a second) and I / O set an end there. */
/** From a handle's centre to the track: half its 4 px width and M3E's 6 px gap. */
export const GAP = 8;
/** `compact`: a short bar for the selection toolbar, its ends' times shown above it only while one is dragged; `fill`
 * lets it take the width its row leaves. */
export function RangeBar(props: { compact?: boolean; fill?: boolean; id?: string } = {}) {
  const id = props.id ?? 'card-range';
  const width = signal(0);
  const fps = () => frameRate();
  const d = () => duration() || 1;
  // the whole film; compact, the stretch and as much again on either side, held still while an end is dragged
  const held = signal<{ lo: number; hi: number } | null>(null);
  const around = () => {
    if (!props.compact) return { lo: 0, hi: d() };
    const { from, to } = span();
    const pad = Math.max(1, to - from);
    return { lo: Math.max(0, from - pad), hi: Math.min(d(), to + pad) };
  };
  const win = () => held() ?? around();
  const x = (t: number) => ((t - win().lo) / Math.max(1e-3, win().hi - win().lo)) * width();
  const tOf = (px: number) => (px / Math.max(1, width())) * (win().hi - win().lo);
  const dragging = signal<'from' | 'to' | null>(null);
  const mode = signal<'frames' | 'seconds' | 'fine'>('frames');
  let x0 = 0;
  let t0 = 0;
  let which: 'from' | 'to' = 'from';
  const snap = (t: number) => (mode() === 'seconds' ? Math.round(t) : Math.round(t * fps()) / fps());
  /** An end's time as the timeline shows it: seconds to the hundredth and the frame. */
  const stamp = (t: number) => `${t.toFixed(2)} s · f${Math.round(t * fps())}`;
  const done = () => {
    dragging.set(null);
    held.set(null);
  };
  const handle = (end: 'from' | 'to') => (
    <View
      ref={spot(`${id}-${end}`)}
      class="absolute top-0 bottom-0 w-6 -ml-(--space-4) items-center justify-center"
      // dragged, an end moves time (the preview follows it): the hand, as on the play bar
      style={{ left: x(span()[end]), cursor: scrubCursor(dragging() === end) }}
      onStartShouldSetResponder={() => true}
      onResponderGrant={(e) => {
        held.set(around());
        x0 = inContent(e).pageX;
        t0 = span()[end];
        which = end;
        mode.set(e.modifiers?.shift ? 'seconds' : e.modifiers?.alt ? 'fine' : 'frames');
        dragging.set(end);
      }}
      onResponderMove={(e) => {
        const dt = tOf(inContent(e).pageX - x0) / (mode() === 'fine' ? 8 : 1);
        // from a moment both handles sit together: the drag's direction says which end it pulls out
        if (span().from === span().to && dt) which = dt < 0 ? 'from' : 'to';
        if (dragging() !== which) dragging.set(which);
        setEnd(which, snap(t0 + dt));
      }}
      onResponderRelease={done}
      onResponderTerminate={done}
      accessibilityLabel={tr('range.handle', { end: end === 'from' ? tr('timeline.from') : tr('timeline.to'), at: stamp(span()[end]) })}
      testID={`${id}-${end}`}
    >
      <View class={`${props.compact ? 'h-8' : 'h-11'} rounded-(--radius-full) bg-primary`} style={{ width: dragging() === end ? 2 : 4 }} />
    </View>
  );
  // each end's time over its handle, kept inside the card and clear of the other end's (a short stretch on a narrow
  // card pushes them apart); the one being dragged stands out, and says how it snaps
  const W = 120;
  const places = () => {
    const room = width() - W;
    let from = Math.max(0, Math.min(room, x(span().from) - (W - 12)));
    let to = Math.max(0, Math.min(room, x(span().to) - 12));
    if (!both() && to < from + W) {
      to = Math.min(room, from + W);
      from = Math.max(0, Math.min(from, to - W));
    }
    return { from, to };
  };
  const label = (end: 'from' | 'to') => {
    return (
      <View class={`absolute top-0 w-30 ${end === 'from' ? 'items-end' : 'items-start'}`} style={{ left: places()[end] }}>
        <View class={`h-6 justify-center rounded-(--radius-sm) px-(--space-2) ${dragging() === end ? 'bg-inverse-surface' : ''}`}>
          <Text
            class={`tabular-nums text-(length:--type-label-medium) leading-(--type-label-medium-line) ${dragging() === end ? 'text-inverse-on-surface' : 'text-muted-foreground'}`}
            testID={`${id}-${end}-time`}
          >
            {stamp(span()[end])}
          </Text>
        </View>
      </View>
    );
  };
  const both = () => span().from === span().to;
  /** A stretch of track from a to b (px): active between the handles, else inactive with the elements' time inside. */
  const seg = (a: number, b: number, active: boolean) => {
    const w = b - a;
    if (w <= 0) return null;
    const outerL = a <= 0,
      outerR = b >= width();
    const l = life();
    return (
      <View
        class={`absolute h-4 overflow-hidden ${outerL ? 'rounded-l-(--radius-sm)' : 'rounded-l-(--radius-xs)'} ${outerR ? 'rounded-r-(--radius-sm)' : 'rounded-r-(--radius-xs)'} ${active ? 'bg-primary' : 'bg-surface-container-highest'}`}
        style={{ left: a, width: w }}
      >
        {!active && l ? (
          <View class="absolute top-0 bottom-0 bg-secondary-container" style={{ left: x(l.start) - a, width: Math.max(2, x(l.end) - x(l.start)) }} />
        ) : null}
      </View>
    );
  };
  return (
    // how to drag it, on a pause over the bar rather than always in sight
    <View class={props.compact ? (props.fill ? 'relative w-full' : 'relative w-40') : 'gap-(--space-1)'} tooltip={<Hint>{tr('range.hint')}</Hint>}>
      <If when={!props.compact || dragging()}>
        <View class={props.compact ? 'absolute inset-x-0 -top-(--space-8) h-6' : 'h-6'}>
          {label('from')}
          <If when={!both()}>{label('to')}</If>
        </View>
      </If>
      <View
        class={`${props.compact && !TOUCH ? 'h-10' : 'h-11'} justify-center`}
        onLayout={bind((e) => width.set(e.bounds.size.width))}
        onStartShouldSetResponder={() => true}
        onResponderGrant={(e) => {
          const t = snap(win().lo + tOf(e.locationX));
          const { from, to } = span();
          setEnd(Math.abs(t - from) <= Math.abs(t - to) ? 'from' : 'to', t);
        }}
        accessibilityLabel={tr('range.label')}
        testID={id}
      >
        {/* M3 Expressive's range slider: the track is cut around each handle, a gap on either side of it, so an end
            sits exactly on its time. Outer ends are half its height round, the ends at a handle extra-small (radius-full beside a small corner would scale the small one to nothing); the picked elements'
            time shows inside the inactive track */}
        {seg(0, x(span().from) - GAP, false)}
        <If when={!both()}>{seg(x(span().from) + GAP, x(span().to) - GAP, true)}</If>
        {seg(x(span().to) + GAP, width(), false)}
        {handle('from')}
        {handle('to')}
      </View>
    </View>
  );
}
