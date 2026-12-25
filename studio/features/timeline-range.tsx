// The work area on the timeline panel (docs/decisions/timeline.md §7.5): the range bar under the time ruler, where a
// drag picks a stretch of time, and the band the work area draws on the ruler and behind the lanes. The work area is
// the pick's stretch (feedback.ts workArea): the same value as the words' start and end, what playing loops and what
// export can take. On the range bar a drag on empty space picks a new stretch, alone (the composition is what it is
// about); a drag of either end moves that end and a drag inside it moves it whole, keeping what is picked; a press that
// does not move lets the work area go. Ends snap as the playhead does, to whole frames.
import { signal, View, type GestureResponderEvent } from 'nsh';
import { t as tr } from 'nsh/i18n';
import { inContent } from '../ui/zoom';
import { scrubCursor, TRIM, type Cursor } from '../ui/cursors';
import { dropWorkArea, moveEnd, moveStart, pickStretch, setSpan, workArea } from './feedback';
import { panelMoments, snapLine } from './timeline-snapping';
import { SNAP_PX, snapNear } from './timeline-snap';
import { DRAG_PX } from './param-looks';
import { compositionLength, timeLength } from './timeline-view';
import { playhead, shownComposition } from '../store';
import { base } from '../api';
import { cacheStrip } from './cache-state';
import { spans } from './cache-strip';

/** The range bar's height (px). */
export const RANGE_BAR = 10;
/** How near an end a press takes that end (px). */
const GRIP = 6;

type Clock = { length: () => number; fps: () => number; width: () => number; x: (t: number) => number };

/** What a press on the range bar drags. */
type Grip = 'new' | 'from' | 'to' | 'whole';

/** The part of the work area under a point `lx` px along the bar. */
function gripAt(c: Clock, lx: number): Grip {
  const w = workArea();
  if (!w) return 'new';
  const [a, b] = [c.x(w.from), c.x(w.to)];
  if (Math.abs(lx - b) <= GRIP) return 'to';
  if (Math.abs(lx - a) <= GRIP) return 'from';
  return lx > a && lx < b ? 'whole' : 'new';
}

const CURSOR: Record<Grip, (held: boolean) => Cursor> = {
  new: scrubCursor,
  whole: scrubCursor,
  from: () => TRIM,
  to: () => TRIM,
};

export function RangeBar(props: Clock) {
  const ranges = (tier: 'memory' | 'disk') => {
    const cache = cacheStrip();
    if (!cache || cache.project !== base() || cache.composition !== shownComposition()) return [];
    return spans(cache.value[tier], cache.value.fps, compositionLength(), props.x);
  };
  const per = () => props.length() / Math.max(1, props.width());
  // the work area stays in the composition, though the ruler runs on to a clip past its end
  const frame = (t: number) => Math.round(Math.max(0, Math.min(compositionLength(), t)) * props.fps()) / props.fps();
  const held = signal(false);
  const over = signal<Grip>('new');
  let grip: Grip = 'new';
  let x0 = 0;
  let t0 = 0;
  let moved = false;
  let was = { from: 0, to: 0 };
  // the moments an end snaps to, read as the drag starts
  let moments: number[] = [];
  const snap = (t: number) => {
    const s = snapNear(t, moments, SNAP_PX * per());
    snapLine.set(s);
    return frame(s ?? t);
  };
  const letGo = () => {
    held.set(false);
    snapLine.set(null);
  };
  return (
    <View
      class="relative overflow-hidden rounded-(--radius-xs) bg-surface-container"
      style={{ height: RANGE_BAR, cursor: CURSOR[over()](held()) }}
      onMouseMove={(e) => !held() && over.set(gripAt(props, e.position.x))}
      onStartShouldSetResponder={() => true}
      onResponderGrant={(e: GestureResponderEvent) => {
        held.set(true);
        moments = panelMoments({ playhead: playhead() });
        grip = gripAt(props, e.locationX);
        x0 = inContent(e).pageX;
        t0 = grip === 'new' ? snap(e.locationX * per()) : e.locationX * per();
        was = workArea() ?? { from: 0, to: 0 };
        moved = false;
      }}
      onResponderMove={(e: GestureResponderEvent) => {
        const dx = inContent(e).pageX - x0;
        if (!moved && Math.abs(dx) < DRAG_PX) return;
        moved = true;
        const t = t0 + dx * per();
        if (grip === 'from') return moveStart(snap(t));
        if (grip === 'to') return moveEnd(snap(t));
        if (grip === 'whole') {
          const long = was.to - was.from;
          const from = Math.max(0, Math.min(compositionLength() - long, snap(was.from + dx * per())));
          return setSpan(from, from + long, playhead());
        }
        const b = snap(t);
        if (b !== t0) pickStretch(Math.min(t0, b), Math.max(t0, b));
      }}
      onResponderRelease={() => {
        letGo();
        if (!moved && grip === 'new') dropWorkArea();
      }}
      onResponderTerminate={letGo}
      accessibilityLabel={tr('timeline.range_bar')}
      testID="timeline-range-bar"
    >
      {ranges('memory').map((rect) => (
        <View class="absolute top-0 h-1 bg-param-green" style={{ ...rect, pointerEvents: 'none' }} testID="timeline-cache-memory" />
      ))}
      {ranges('disk').map((rect) => (
        <View class="absolute bottom-0 h-1 bg-param-blue" style={{ ...rect, pointerEvents: 'none' }} testID="timeline-cache-disk" />
      ))}
      <If when={workArea()}>
        {(w) => (
          <View
            class="absolute top-0 bottom-0 rounded-(--radius-xs) bg-primary/35"
            style={{ left: props.x(w().from), width: Math.max(2, props.x(w().to) - props.x(w().from)), pointerEvents: 'none' }}
            testID="timeline-work-area"
          >
            {/* its ends, dragged to move them */}
            <View class="absolute top-0 bottom-0 left-0 w-0.5 bg-primary" />
            <View class="absolute top-0 bottom-0 right-0 w-0.5 bg-primary" />
          </View>
        )}
      </If>
    </View>
  );
}

/** The work area drawn as a band, `left` px over from where the clock's 0 is: on the ruler and behind the lanes. */
export function WorkAreaBand(props: { x: (t: number) => number; left?: number; tint: string; testID: string }) {
  return (
    <If when={workArea()}>
      {(w) => (
        <View
          class={`absolute top-0 bottom-0 ${props.tint}`}
          style={{ left: (props.left ?? 0) + props.x(w().from), width: Math.max(1, props.x(w().to) - props.x(w().from)), pointerEvents: 'none' }}
          testID={props.testID}
        />
      )}
    </If>
  );
}

/** What lies past the composition's end, when a clip runs there (§7.11): drawn over the lanes in the outside tone, so the
 * part of a clip out there reads as not shown, and the end is seen. */
export function PastEndBand(props: { x: (t: number) => number; testID: string }) {
  return (
    <If when={timeLength() > compositionLength()}>
      <View
        class="absolute top-0 bottom-0 bg-surface-container-low/60"
        style={{ left: props.x(compositionLength()), width: props.x(timeLength()) - props.x(compositionLength()), pointerEvents: 'none' }}
        testID={props.testID}
      />
    </If>
  );
}
