// The timeline panel's time ruler and, under it, the range bar. The ruler is ticked in whole steps of
// time far enough apart for their labels, with the playhead's head on it and the work area as a band; a press on it
// puts the playhead on the frame under the pointer, and on along while held. The range bar picks the work area
// (timeline-range.tsx). The playhead's head is a short cap and a pentagon.
// Design: docs/decisions/timeline.md#playhead, §7.5.
import { Canvas, signal, Text, token, View, type CanvasRenderingContext2D, type GestureResponderEvent, type JSX } from 'nsh';
import { t as tr } from 'nsh/i18n';
import { playhead } from '../store';
import { inContent } from '../ui/zoom';
import { lit } from './feedback-lit';
import { panelMoments, snapLine } from './timeline-snapping';
import { SNAP_PX, snapNear } from './timeline-snap';
import { RangeBar, WorkAreaBand } from './timeline-range';
import { compositionLength, lanesRoom } from './timeline-view';

/** The least room between two labelled ticks (px). */
const LABEL_ROOM = 64;
/** The steps a tick may be (seconds), smallest first. */
const STEPS = [0.1, 0.2, 0.5, 1, 2, 5, 10, 15, 30, 60, 120, 300, 600];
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
/** The ruler and the range bar (or `bar` in its place: compare mode's strip of changes) over the lanes: `width` points
 * for the whole composition (at the lanes' zoom), scrolled `scroll` points left as the lanes are (timeline-view.ts). */
export function TimeRuler(props: {
  length: () => number;
  fps: () => number;
  width: () => number;
  x: (t: number) => number;
  scroll: () => number;
  bar?: JSX.Element;
}) {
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
  // the playhead stays in the composition, though the ruler runs on to a clip past its end
  const frameAt = (t: number) => {
    const f = Math.floor(Math.max(0, Math.min(compositionLength(), t)) * props.fps() + 1e-6);
    return Math.min(f, Math.max(0, Math.ceil(compositionLength() * props.fps()) - 1)) / props.fps();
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
        {props.bar ?? <RangeBar length={props.length} fps={props.fps} width={props.width} x={props.x} />}
      </View>
    </View>
  );
}
