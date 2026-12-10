// The curve area's tools around its plot (curve-area.tsx): the hand that moves the plot (Space over the area, or its
// button), the button that shows everything again, the grip at its top edge that makes it taller or shorter, and the
// canvas over the plot that draws the playhead and the box being drawn. How the wheel, a pinch and the hand move the
// plot is curve-zoom.ts.
import { Canvas, cleanup, signal, token, View, type GestureResponderEvent } from 'nsh';
import { t as tr } from 'nsh/i18n';
import { playhead } from '../store';
import { IconButton } from '../ui/button';
import { ROW_DIVIDER } from '../ui/cursors';
import { inContent } from '../ui/zoom';
import { noteHandle } from '../ui/collapse';
import { here } from '../scope';
import { curveHeight, setParamsView } from './params';
import { clampHeight } from './curve-zoom';
import type { CurveView, Plot as PlotFrame, samplerOf } from './curve-maths';

/** The pointer is over the curve area: Space then takes the hand instead of playing (shortcuts.ts). */
export const overCurve = signal(false);
/** The hand is held: a drag on the plot moves it instead of picking or drawing a box. */
export const hand = signal(false);
/** Space over the curve area: the hand taken, or put down again. False when the pointer is elsewhere (Space plays). */
export function spaceOverCurve(): boolean {
  if (!overCurve()) return false;
  hand.set(!hand());
  return true;
}

/** In the curve area's header: the hand, and back to everything (the whole stretch, the value's own scale). */
export function ZoomTools(props: { zoomed: () => boolean; onFit: () => void }) {
  return (
    <View class="flex-row items-center gap-(--space-1)">
      <IconButton
        icon="hand"
        size="sm"
        selected={hand()}
        label={tr('curve.hand')}
        hint={tr('curve.hand_hint')}
        onPress={() => hand.set(!hand())}
        testID="curve-hand"
      />
      <IconButton icon="scan" size="sm" disabled={!props.zoomed()} label={tr('curve.fit')} onPress={props.onFit} testID="curve-fit" />
    </View>
  );
}

/** The grip at the curve area's top edge, where it has room to grow (the area stands on the row of controls): dragged
 * up the plot is taller, down shorter (between curve-zoom.ts's least and most), drawn as it moves and kept on this
 * device when let go. */
export function HeightGrip() {
  const held = signal(false);
  const w = here();
  const hold = (on: boolean) => {
    held.set(on);
    w.run(() => noteHandle('curve', on));
  };
  cleanup(() => w.run(() => noteHandle('curve', false)));
  let y0 = 0,
    h0 = 0;
  return (
    <View
      class="h-3 items-center justify-center"
      style={{ cursor: ROW_DIVIDER }}
      onStartShouldSetResponder={() => true}
      onResponderGrant={(e: GestureResponderEvent) => {
        y0 = inContent(e).pageY;
        h0 = curveHeight();
        hold(true);
      }}
      onResponderMove={(e: GestureResponderEvent) => curveHeight.set(clampHeight(h0 - (inContent(e).pageY - y0)))}
      onResponderRelease={() => {
        hold(false);
        setParamsView({ curveH: curveHeight() });
      }}
      onResponderTerminate={() => hold(false)}
      accessibilityLabel={tr('curve.height')}
      testID="curve-grip"
    >
      <View class={`h-1 w-10 rounded-(--radius-full) ${held() ? 'bg-primary' : 'bg-outline'}`} style={{ pointerEvents: 'none' }} />
    </View>
  );
}

/** What moves over the plot: the playhead (in value view with where the value is there, one binary search) and the box
 * being drawn. A canvas of its own, so the plot under it is not drawn again as they move. */
export function Overlay(props: {
  start: () => number;
  view: () => CurveView;
  sampler: () => ReturnType<typeof samplerOf>;
  pl: () => PlotFrame | null;
  win: () => { from: number; to: number } | null;
  box: () => { x0: number; y0: number; x1: number; y1: number } | null;
}) {
  return (
    <Canvas
      class="absolute inset-0"
      style={{ pointerEvents: 'none' }}
      testID="curve-playhead"
      draw={(cx, size) => {
        cx.clearRect(0, 0, size.width, size.height);
        const pl = props.pl();
        const w = props.win();
        if (pl && w) {
          const t = playhead() - props.start();
          const xp = pl.x(t);
          if (xp >= pl.x(w.from) - 1 && xp <= pl.x(w.to) + 1) {
            cx.strokeStyle = token('primary') as string;
            cx.lineWidth = 2;
            cx.beginPath();
            cx.moveTo(xp, 0);
            cx.lineTo(xp, size.height);
            cx.stroke();
            if (props.view() === 'value') {
              cx.fillStyle = token('primary') as string;
              cx.beginPath();
              cx.arc(xp, pl.y(props.sampler().numberAt(t)), 4, 0, Math.PI * 2);
              cx.fill();
            }
          }
        }
        const b = props.box();
        if (b) {
          cx.fillStyle = token('primary') as string;
          cx.globalAlpha = 0.1;
          cx.fillRect(Math.min(b.x0, b.x1), Math.min(b.y0, b.y1), Math.abs(b.x1 - b.x0), Math.abs(b.y1 - b.y0));
          cx.globalAlpha = 1;
          cx.strokeStyle = token('primary') as string;
          cx.lineWidth = 1.2;
          cx.setLineDash([4, 3]);
          cx.strokeRect(Math.min(b.x0, b.x1), Math.min(b.y0, b.y1), Math.abs(b.x1 - b.x0), Math.abs(b.y1 - b.y0));
          cx.setLineDash([]);
        }
      }}
    />
  );
}
