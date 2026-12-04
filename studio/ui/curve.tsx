// A speed curve set by hand, as video editors draw one: a cubic bezier from the start (bottom left) to the stop (top
// right) whose two handles are dragged in the square, with the four numbers (x1, y1, x2, y2) under it and a few curves to
// start from. Time runs across, the value up; a handle above the top or below the bottom swings past or pulls back first.
// Drawn on a canvas, as ui/progress.tsx draws.
import { dragCursor, PRECISE } from './cursors';
import { Canvas, signal, Text, token, View } from 'nsh';
import { t as tr } from 'nsh/i18n';
import { Chip } from './chip';

export type Bezier = [number, number, number, number];
/** The curves to start from: M3's easings (an ease in speeds up, an ease out slows down to the stop) and none. */
export const CURVES: { key: 'linear' | 'in' | 'out' | 'in_out'; p: Bezier }[] = [
  { key: 'linear', p: [0, 0, 1, 1] },
  { key: 'in', p: [0.3, 0, 0.8, 0.15] },
  { key: 'out', p: [0.05, 0.7, 0.1, 1] },
  { key: 'in_out', p: [0.2, 0, 0, 1] },
];
const LABEL = { linear: 'review.curve_linear', in: 'review.curve_in', out: 'review.curve_out', in_out: 'review.curve_in_out' } as const;

/** The square's size in points, its inset, and how far past 0 and 1 a value can be dragged (a swing past the stop). */
const W = 176;
const H = 144;
const PAD = 12;
const LO = -0.5;
const HI = 1.5;
/** The curve's line and a handle's dot, in points. */
const LINE = 2;
const DOT = 5;

const round = (v: number) => Math.round(v * 100) / 100;
const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
/** Where progress u and value v sit in the square: the value's 0 and 1 a third in from its edges. */
const VIEW = { lo: -0.25, hi: 1.25 };
const px = (u: number) => PAD + u * (W - 2 * PAD);
const py = (v: number) => H - PAD - ((v - VIEW.lo) / (VIEW.hi - VIEW.lo)) * (H - 2 * PAD);
const ux = (x: number) => (x - PAD) / (W - 2 * PAD);
const vy = (y: number) => VIEW.lo + ((H - PAD - y) / (H - 2 * PAD)) * (VIEW.hi - VIEW.lo);

export function CurveEditor(props: { value: Bezier; onChange: (p: Bezier) => void; label: string; changed?: boolean; testID?: string }) {
  // the handle a press took: 0 the start's, 1 the stop's
  const held = signal<0 | 1 | null>(null);
  let x0 = 0,
    y0 = 0,
    from: Bezier = [0, 0, 1, 1];
  const grant = (e: { locationX: number; locationY: number }) => {
    const p = props.value;
    const d = (u: number, v: number) => Math.hypot(px(u) - e.locationX, py(v) - e.locationY);
    held.set(d(p[0], p[1]) <= d(p[2], p[3]) ? 0 : 1);
    x0 = e.locationX;
    y0 = e.locationY;
    from = [...p];
  };
  const move = (e: { locationX: number; locationY: number }) => {
    const h = held();
    if (h === null) return;
    const k = h * 2;
    const next: Bezier = [...from];
    // a handle moves by the pointer's travel from where it was, so a press beside it does not make it jump
    next[k] = round(clamp(from[k]! + ux(e.locationX) - ux(x0), 0, 1));
    next[k + 1] = round(clamp(from[k + 1]! + vy(e.locationY) - vy(y0), LO, HI));
    if (next.some((v, i) => v !== props.value[i])) props.onChange(next);
  };
  const same = (a: Bezier, b: Bezier) => a.every((v, i) => Math.abs(v - b[i]!) < 1e-3);
  return (
    <View class="flex-row flex-wrap items-start gap-(--space-3)" testID={props.testID}>
      <View class="gap-(--space-1)">
        <View
          class="rounded-(--radius-sm) bg-surface-container-highest"
          // points are set precisely here; one held moves under the closed hand
          style={{ width: W, height: H, cursor: held() === null ? PRECISE : dragCursor(true) }}
          onStartShouldSetResponder={() => true}
          onResponderGrant={grant}
          onResponderMove={move}
          onResponderRelease={() => held.set(null)}
          onResponderTerminate={() => held.set(null)}
          accessibilityLabel={props.label}
          testID={props.testID && `${props.testID}-plot`}
        >
          <Canvas
            style={{ width: W, height: H, pointerEvents: 'none' }}
            draw={(cx) => {
              const [x1, y1, x2, y2] = props.value;
              const h = held();
              cx.clearRect(0, 0, W, H);
              // where the move starts and where it stops: the value's 0 and 1
              cx.strokeStyle = token('muted-foreground') as string;
              cx.globalAlpha = 0.3;
              cx.lineWidth = 1;
              for (const v of [0, 1]) {
                cx.beginPath();
                cx.moveTo(px(0), py(v));
                cx.lineTo(px(1), py(v));
                cx.stroke();
              }
              cx.globalAlpha = 1;
              // the handles' arms
              cx.strokeStyle = token('muted-foreground') as string;
              cx.lineWidth = 1;
              cx.beginPath();
              cx.moveTo(px(0), py(0));
              cx.lineTo(px(x1), py(y1));
              cx.moveTo(px(1), py(1));
              cx.lineTo(px(x2), py(y2));
              cx.stroke();
              // the curve
              cx.strokeStyle = token('primary') as string;
              cx.lineWidth = LINE;
              cx.lineCap = 'round';
              cx.beginPath();
              cx.moveTo(px(0), py(0));
              cx.bezierCurveTo(px(x1), py(y1), px(x2), py(y2), px(1), py(1));
              cx.stroke();
              // its ends, and the handles (the one held larger)
              cx.fillStyle = token('primary') as string;
              for (const [u, v, r] of [
                [0, 0, 3],
                [1, 1, 3],
                [x1, y1, h === 0 ? DOT + 2 : DOT],
                [x2, y2, h === 1 ? DOT + 2 : DOT],
              ] as const) {
                cx.beginPath();
                cx.arc(px(u), py(v), r, 0, Math.PI * 2);
                cx.fill();
              }
            }}
          />
        </View>
        <Text
          class={`tabular-nums text-(length:--type-label-small) leading-(--type-label-small-line) ${props.changed ? 'text-primary' : 'text-muted-foreground'}`}
          testID={props.testID && `${props.testID}-numbers`}
        >
          {props.value.map((v) => String(round(v))).join(', ')}
        </Text>
      </View>
      <View class="flex-row flex-wrap gap-(--space-2)" style={{ maxWidth: W }}>
        {CURVES.map((c) => (
          <Chip
            label={tr(LABEL[c.key])}
            size="sm"
            selected={same(props.value, c.p)}
            onPress={() => props.onChange([...c.p])}
            testID={props.testID && `${props.testID}-${c.key}`}
          />
        ))}
      </View>
    </View>
  );
}
