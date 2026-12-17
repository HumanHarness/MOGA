// The timeline panel's time ruler and, under it, the range bar and the cache bar. The ruler is ticked in whole steps of
// time far enough apart for their labels, with the playhead's head on it and the work area as a band; a press on it
// puts the playhead on the frame under the pointer, and on along while held. The range bar picks the work area
// (timeline-range.tsx). The cache bar, 4 px high, says for each frame where its picture is (cache-bar.ts):
// in memory green, baked to disk blue, baking a lighter blue, stale (made before an edit) the old colour faded and
// hatched; hovered, a stretch says what it is and how many frames. The playhead's head is a short cap and a pentagon.
// Design: docs/decisions/timeline.md#playhead, #cache-bar, §7.5.
import { Canvas, signal, Text, token, View, type CanvasRenderingContext2D, type GestureResponderEvent } from 'nsh';
import { Button as Press } from 'nsh/base';
import { Hint } from '../ui/button';
import { t as tr } from 'nsh/i18n';
import { perScope } from '../scope';
import { playhead, timelineComposition } from '../store';
import { inContent } from '../ui/zoom';
import { bakeView } from './bake-status';
import { lit } from './feedback-lit';
import { cacheBar, type CacheState, type Stretch } from './cache-bar';
import { panelMoments, snapLine } from './timeline-snapping';
import { SNAP_PX, snapNear } from './timeline-snap';
import { RangeBar, WorkAreaBand } from './timeline-range';
import { lanesRoom } from './timeline-view';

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

/** The playhead's head: its width, its cap's height and its whole height (px). */
const HEAD_W = 11;
const CAP = 4;
const HEAD_H = 12;
/** A short cap and a pentagon pointing down at the line, in the primary colour. */
function drawHead(cx: CanvasRenderingContext2D) {
  cx.clearRect(0, 0, HEAD_W, HEAD_H);
  cx.fillStyle = token('primary') as string;
  cx.beginPath();
  cx.moveTo(0, 0);
  cx.lineTo(HEAD_W, 0);
  cx.lineTo(HEAD_W, CAP + 3);
  cx.lineTo(HEAD_W / 2, HEAD_H);
  cx.lineTo(0, CAP + 3);
  cx.closePath();
  cx.fill();
}
/** A stale stretch's hatching: thin diagonal strokes in its old colour over its faded fill. */
function hatch(cx: CanvasRenderingContext2D, w: number, h: number) {
  cx.clearRect(0, 0, w, h);
  cx.strokeStyle = token('label-blue') as string;
  cx.globalAlpha = 0.6;
  cx.lineWidth = 1;
  cx.beginPath();
  for (let x = -h; x < w; x += 4) {
    cx.moveTo(x, h);
    cx.lineTo(x + h, 0);
  }
  cx.stroke();
}

const memories = perScope(() => ({ key: '', last: [] as Stretch[], stale: [] as Stretch[] }));

/** The ruler, the range bar and the cache bar over the lanes: `width` points for the whole composition (at the lanes'
 * zoom), scrolled `scroll` points left as the lanes are (timeline-view.ts). */
export function TimeRuler(props: { length: () => number; fps: () => number; width: () => number; x: (t: number) => number; scroll: () => number }) {
  const memory = memories();
  const ticks = () => {
    const step = tickStep(props.length(), props.width());
    const out: number[] = [];
    // only the ticks in the stretch shown (and one either side, so a label cut at the edge still shows its part)
    const per = props.length() / Math.max(1, props.width());
    const from = Math.max(0, Math.floor((props.scroll() * per) / step) - 1);
    const to = props.scroll() + lanesRoom();
    for (let k = from; k * step <= props.length() + 1e-9 && props.x(k * step) <= to + LABEL_ROOM; k++) out.push(+(k * step).toFixed(6));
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
  const stretches = () => cacheBar(bakeView(), timelineComposition() ?? '', memory);
  return (
    <View class="flex-1 justify-end overflow-hidden" testID="timeline-ruler-area">
      <View style={{ width: props.width(), marginLeft: -props.scroll() }}>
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
          {/* the work area: the pick's stretch, picked on the range bar under the ruler */}
          <WorkAreaBand x={props.x} tint="bg-primary/12" testID="timeline-ruler-work-area" />
          {/* the moment (a line) or stretch (a band) of the feedback pointed at (feedback-lit.tsx) */}
          <If when={lit()?.stretch}>
            <View
              class={`absolute bottom-0 top-0 rounded-(--radius-xs) ${lit()!.stretch!.to === undefined ? 'bg-primary' : 'bg-primary/25'}`}
              style={{
                left: props.x(lit()!.stretch!.t) - (lit()!.stretch!.to === undefined ? 2 : 0),
                width: Math.max(4, props.x(lit()!.stretch!.to ?? lit()!.stretch!.t) - props.x(lit()!.stretch!.t)),
                pointerEvents: 'none',
              }}
              testID="timeline-ruler-lit"
            />
          </If>
          {ticks().at.map((t) => (
            <View class="absolute bottom-0 top-0 justify-between" style={{ left: props.x(t), width: LABEL_ROOM, pointerEvents: 'none' }}>
              <Text class="pl-(--space-1) text-(length:--type-label-small) leading-(--type-label-small-line) text-muted-foreground">
                {label(t, ticks().step)}
              </Text>
              <View class="h-2 w-px bg-muted-foreground/40" />
            </View>
          ))}
          {/* the head: a short cap and a pentagon pointing down at the line */}
          <Canvas
            class="absolute bottom-0"
            style={{ left: props.x(playhead()) - HEAD_W / 2, width: HEAD_W, height: HEAD_H, pointerEvents: 'none' }}
            draw={(cx) => drawHead(cx)}
            testID="timeline-playhead-head"
          />
        </View>
        <RangeBar length={props.length} fps={props.fps} width={props.width} x={props.x} />
        <View class="relative overflow-hidden rounded-(--radius-xs) bg-surface-container" style={{ height: CACHE_BAR }} testID="timeline-cache-bar">
          {stretches().map((s) => {
            const w = Math.max(1, props.x(s.to) - props.x(s.from));
            const fps = props.fps();
            const words = tr('timeline.cache_hover', { state: tr(`timeline.cache_${s.state}`), frames: Math.max(1, Math.round((s.to - s.from) * fps)) });
            return (
              // hovered, it says what the stretch is and how many frames; nothing on it is pressed
              <Press
                class={`absolute top-0 bottom-0 ${DRAWN[s.state]}`}
                style={{ left: props.x(s.from), width: w }}
                accessibilityLabel={words}
                tooltip={<Hint>{words}</Hint>}
                testID={`timeline-cache-${s.state}`}
              >
                <If when={s.state === 'stale'}>
                  <Canvas class="absolute inset-0" style={{ pointerEvents: 'none' }} draw={(cx, size) => hatch(cx, size.width, size.height)} />
                </If>
              </Press>
            );
          })}
        </View>
      </View>
    </View>
  );
}
