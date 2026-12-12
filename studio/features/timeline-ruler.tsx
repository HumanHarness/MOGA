// The timeline panel's time ruler and, under it, its cache bar. The ruler is ticked in whole steps of time far enough
// apart for their labels, with the playhead's head on it; a press on it puts the playhead on the frame under the
// pointer, and on along while held. The cache bar, 4 px high, says for each frame where its picture is (cache-bar.ts):
// in memory green, baked to disk blue, baking a lighter blue, stale (made before an edit) the old colour faded.
// Design: docs/decisions/timeline.md#playhead, #cache-bar.
import { signal, Text, View, type GestureResponderEvent } from 'nsh';
import { t as tr } from 'nsh/i18n';
import { perScope } from '../scope';
import { composition, playhead } from '../store';
import { inContent } from '../ui/zoom';
import { bakeView } from './bake-status';
import { cacheBar, type CacheState, type Stretch } from './cache-bar';
import { panelMoments, snapLine } from './timeline-snapping';
import { SNAP_PX, snapNear } from './timeline-snap';

/** The least room between two labelled ticks (px). */
const LABEL_ROOM = 64;
/** The steps a tick may be (seconds), smallest first. */
const STEPS = [0.1, 0.2, 0.5, 1, 2, 5, 10, 15, 30, 60, 120, 300, 600];
/** The cache bar's height (px). */
export const CACHE_BAR = 4;

const DRAWN: Record<CacheState, string> = {
  ram: 'bg-label-green',
  disk: 'bg-label-blue',
  baking: 'bg-label-blue/50',
  stale: 'bg-label-blue/20',
};

/** The step between labelled ticks for `length` seconds across `width` px. */
export function tickStep(length: number, width: number): number {
  const per = length / Math.max(1, width);
  return STEPS.find((s) => s / per >= LABEL_ROOM) ?? STEPS.at(-1)!;
}

/** A tick's label: whole seconds as 0:05, a part of one as 1.5s. */
const label = (t: number, step: number) => {
  if (step < 1) return `${+t.toFixed(1)}s`;
  const m = Math.floor(t / 60);
  const s = Math.round(t - m * 60);
  return `${m}:${String(s).padStart(2, '0')}`;
};

const memories = perScope(() => ({ key: '', last: [] as Stretch[], stale: [] as Stretch[] }));

export function TimeRuler(props: { length: () => number; fps: () => number; width: () => number; x: (t: number) => number }) {
  const memory = memories();
  const ticks = () => {
    const step = tickStep(props.length(), props.width());
    const out: number[] = [];
    for (let k = 0; k * step <= props.length() + 1e-9; k++) out.push(+(k * step).toFixed(6));
    return { step, at: out };
  };
  const frameAt = (t: number) => {
    const f = Math.floor(Math.max(0, Math.min(props.length(), t)) * props.fps() + 1e-6);
    return Math.min(f, Math.max(0, Math.ceil(props.length() * props.fps()) - 1)) / props.fps();
  };
  let t0 = 0;
  let x0 = 0;
  // the moments the playhead snaps to while it is dragged, read as the drag starts
  let moments: number[] = [];
  const held = signal(false);
  const put = (t: number) => {
    const s = snapNear(t, moments, (SNAP_PX * props.length()) / Math.max(1, props.width()));
    snapLine.set(s);
    playhead.set(frameAt(s ?? t));
  };
  const letGo = () => {
    held.set(false);
    snapLine.set(null);
  };
  const stretches = () => cacheBar(bakeView(), composition() ?? '', memory);
  return (
    <View class="flex-1 justify-end" testID="timeline-ruler-area">
      <View
        class="relative h-6 overflow-hidden"
        onStartShouldSetResponder={() => true}
        onResponderGrant={(e: GestureResponderEvent) => {
          held.set(true);
          t0 = (e.locationX / Math.max(1, props.width())) * props.length();
          x0 = inContent(e).pageX;
          moments = panelMoments({});
          put(t0);
        }}
        onResponderMove={(e: GestureResponderEvent) => put(t0 + ((inContent(e).pageX - x0) / Math.max(1, props.width())) * props.length())}
        onResponderRelease={letGo}
        onResponderTerminate={letGo}
        accessibilityLabel={tr('timeline.ruler')}
        testID="timeline-ruler"
      >
        {ticks().at.map((t) => (
          <View class="absolute bottom-0 top-0 justify-between" style={{ left: props.x(t), width: LABEL_ROOM, pointerEvents: 'none' }}>
            <Text class="pl-(--space-1) text-(length:--type-label-small) leading-(--type-label-small-line) text-muted-foreground">
              {label(t, ticks().step)}
            </Text>
            <View class="h-2 w-px bg-muted-foreground/40" />
          </View>
        ))}
        <View
          class="absolute bottom-0 h-3 w-3 rounded-b-(--radius-xs) bg-primary"
          style={{ left: props.x(playhead()) - 6, pointerEvents: 'none' }}
          testID="timeline-playhead-head"
        />
      </View>
      <View class="relative overflow-hidden rounded-(--radius-xs) bg-surface-container" style={{ height: CACHE_BAR }} testID="timeline-cache-bar">
        {stretches().map((s) => (
          <View
            class={`absolute top-0 bottom-0 ${DRAWN[s.state]}`}
            style={{ left: props.x(s.from), width: Math.max(1, props.x(s.to) - props.x(s.from)) }}
            testID={`timeline-cache-${s.state}`}
          />
        ))}
      </View>
    </View>
  );
}
