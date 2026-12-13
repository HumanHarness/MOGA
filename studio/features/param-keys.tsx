// The keyframes of an element's own tab on the play bar, and the magnet for snapping to them. The keyframes sit on a row of their
// own directly above the track, as wide as it so each stands over its moment, one per moment and never two. With a
// value picked (its chip), the row holds that value's keyframes alone, in its colour; with none, it follows the value
// whose keyframe is nearest the playhead, its keyframes in its colour and the moments only other values have a
// keyframe at small and muted, so it changes as the playhead moves (param-looks.ts rowPlan, rowFollows).
//
// The row is one canvas, drawn as a list too long to make a view of each is: only the moments between the bar's `from`
// and `to` (the window it shows) are drawn, each by the room it has (param-looks.ts lookAt): a diamond where its
// neighbours are 12 points away or more, a tick down to 3, and under that a band with the followed value's line in it,
// where a camera path baked to a keyframe every frame is too dense to tell one from the next. The moments are worked out
// once per change of the keyframes (rowPlanned) and drawn again only when the value followed, the window or the width
// changes; what moves with the playhead (the moment at it, larger and outlined) is drawn on a canvas of its own over it.
//
// A press takes the nearest moment drawn within reach (pressedMoment: never its neighbour, however close they are) and
// takes the playhead there; a diamond of the value followed held and dragged sideways (past DRAG_PX; less is a press)
// moves that keyframe to another moment on a whole frame (set_param, once let go), never past the value's keyframe
// before or after it, caught by the other keyframes and the playhead while snapping is on, the playhead following it and
// the stage showing the keyframe's value there as it goes (tune).
// With a value picked, its keyframes are edited here (key-edit.ts): a press picks one out, a second press opens its
// value (key-popover.tsx), and a hollow diamond at the playhead adds one there. With none picked, a press on the moment
// the playhead already stands on picks its value (focusValue): the row then holds that value's keyframes, the one pressed
// picked out. Over the row, the values' chips (param-chips.tsx: 全部 and one per value with keyframes) in a line that scrolls
// sideways pick one without opening the column's list. Each diamond drawn (a few dozen at most,
// whatever the keyframes) has an empty view over it with its words and testID, for tests and screen readers. The
// magnet (SnapToggle) turns snapping on and off: dragging time on the play bar stops at a keyframe near the pointer
// (snapTo).
import { keyShape, type KeyShape, type KeySide } from '../../core/key-shape.ts';
import { Canvas, computed, signal, token, View, type CanvasRenderingContext2D, type GestureResponderEvent } from 'nsh';
import { Button as Press } from 'nsh/base';
import { t as tr } from 'nsh/i18n';
import { playhead, playing, stamp } from '../store';
import { POINTER, type Cursor } from '../ui/cursors';
import { Hint, IconButton } from '../ui/button';
import { Icon } from '../ui/icon';
import { PARAM_LOOK } from '../ui/param-look';
import { inContent } from '../ui/zoom';
import { seek } from './feedback';
import { tokenList } from './choices';
import { valueFocus } from './adjusted';
import { samplerOf, tokenMap } from './curve-maths';
import { addGhost, closeValue, focusMoved, focusedKey, ghost, pressKey } from './key-edit';
import { KeyPopover } from './key-popover';
import { focusValue } from './param-chips';
import { cancelStop, dropStop, holdStop, type KeyDrag } from './held-keys';
import { DRAG_PX, keyDrag, lookAt, momentOnFrame, momentsIn, pressedMoment, rowKey, type RowKey, type RowLook } from './param-looks';
import { filtered, frameOf, lookOf, marks, params, rowFollowing, rowPlanned, setParamsView, shown as valueOf, snapping, snapTo } from './params';

/** How near (px) a dragged moment has to come to a keyframe to be caught by it. */
export const SNAP_PX = 8;
/** A diamond's press target (px): at least 24, whatever the diamond's size; a press takes the nearest moment within
 * half of it. */
const HIT = 24;
/** The row's height (points, h-7) and a diamond's half height at each size: the icon's diamond is 20/24 of its box. */
const ROW_H = 28;
const half = (size: number) => (size * 10) / 24;

/** The moments in the window, each with its place along the row and how it is drawn. */
type Laid = { from: number; to: number; xs: Float64Array; looks: RowLook[] };

/** The row of keyframes over the play bar's track, on its clock (`from` to `to`: the window it shows), only in an
 * element's tab with keyframes. */
export function KeyRow(props: { from: number; to: number }) {
  const width = signal(0);
  /** The keyframe being dragged (value and moment), and where it is now. */
  const drag = signal<{ name: string; t: number; to: number } | null>(null);
  /** The moment under the pointer (its place in the plan), for its words and its highlight; -1: none. */
  const hovered = signal(-1);
  const cursor = signal<Cursor | undefined>(undefined);
  const span = () => props.to - props.from || 1;
  const x = (t: number) => ((t - props.from) / span()) * width();
  const plan = rowPlanned;
  const follows = rowFollowing;
  /** The moment on the playhead's frame (-1: none): the one thing on the row that follows the playhead. */
  const here = computed(() => {
    const p = params();
    return p ? momentOnFrame(plan(), frameOf(playhead(), p.fps)) : -1;
  });
  /** The moments in the window, laid out: worked out again when the keyframes, the window or the width change. */
  const laid = computed<Laid>(() => {
    const pl = plan();
    const start = props.from;
    const end = props.to;
    const pixelsPerSecond = width() / (end - start || 1);
    const position = (i: number) => (pl.ts[i]! - start) * pixelsPerSecond;
    const [from, to] = momentsIn(pl, start, end);
    const n = to - from;
    const xs = new Float64Array(n);
    for (let i = 0; i < n; i++) xs[i] = position(from + i);
    // the room a moment has: the nearer of its neighbours, those just outside the window too
    const looks: RowLook[] = [];
    for (let i = 0; i < n; i++) {
      const k = from + i;
      const l = k > 0 ? xs[i]! - position(k - 1) : Infinity;
      const r = k + 1 < pl.ts.length ? position(k + 1) - xs[i]! : Infinity;
      looks.push(lookAt(Math.min(l, r)));
    }
    return { from, to, xs, looks };
  });
  const keyAt = (i: number) => {
    const p = params();
    return rowKey(plan(), i, follows(), p ? frameOf(playhead(), p.fps) : NaN);
  };
  const names = (k: RowKey) => {
    const p = params();
    return k.names.map((n) => p?.params.find((x) => x.name === n)?.label ?? n).join('、');
  };
  const label = (k: RowKey) => `${names(k)} · ${stamp(k.t - (params()?.start ?? 0))}`;
  /** The diamonds drawn, a view each for tests and screen readers (only diamonds: at most one per 12 points). */
  const diamonds = computed(() => {
    const l = laid();
    const out: RowKey[] = [];
    for (let i = 0; i < l.looks.length; i++) if (l.looks[i] === 'diamond') out.push(rowKey(plan(), l.from + i, follows(), NaN));
    return out;
  });
  /** The followed value's keyframes compiled, for its line inside a band. */
  const tokens = computed(() => tokenMap(tokenList(valueFocus()?.composition ?? '')));
  const followed = computed(() => {
    const p = params();
    const f = follows();
    if (!p || !f) return null;
    const x = p.params.find((v) => v.name === f);
    return x?.stops && x.stops.every((s) => typeof s.v === 'number') ? { p, sm: samplerOf(x.stops, tokens()) } : null;
  });
  /** How the value moves through the keyframe a diamond stands for (core/key-shape.ts): its shape. */
  const shapeOf = (k: RowKey): KeyShape => {
    const p = params();
    const stops = p?.params.find((v) => v.name === k.name)?.stops ?? [];
    return keyShape(
      stops,
      stops.findIndex((s) => Math.abs(p!.start + s.t - k.t) < 1e-6),
    );
  };
  const inkOf = (name: string) => {
    const p = params();
    return p ? (token(PARAM_LOOK[lookOf(p, name)].ink) as string) : (token('primary') as string);
  };

  let x0 = 0;
  let moved = false;
  /** The keyframe held, for the holder: the element's values as its drag started. */
  let held: KeyDrag | null = null;
  const keyOf = (d: { name: string; t: number }, p: KeyDrag['p']) => (held ??= { p, name: d.name, t: d.t });
  /** Where the keyframe is drawn on the row while it is held. */
  const show = (to: number | null) => {
    const d = drag();
    if (d && to !== null) drag.set({ ...d, to });
  };
  /** What a press at x takes: the nearest moment drawn within reach, and how it is drawn there. */
  const hitAt = (lx: number) => {
    const i = pressedMoment(plan(), lx, x, HIT / 2);
    const l = laid();
    return i >= 0 ? { i, look: i >= l.from && i < l.to ? l.looks[i - l.from]! : ('band' as RowLook) } : null;
  };
  /** Whether the press is a diamond of the value followed, which a drag moves in time; and whether it is the value
   * followed's at all. */
  let draggable = false;
  let pressedMine = false;
  let pressedHere = false;
  const grant = (e: GestureResponderEvent) => {
    const h = hitAt(e.locationX);
    if (!h) return;
    const k = keyAt(h.i);
    x0 = inContent(e).pageX;
    moved = false;
    held = null;
    draggable = k.mine && h.look === 'diamond';
    playing.set(false);
    pressedMine = k.mine;
    pressedHere = k.here;
    drag.set({ name: k.name, t: k.t, to: k.t });
  };
  /** Whether a press at x lands on a diamond of the value followed: held, the row takes the pointer to drag it. */
  const grabs = (lx: number) => {
    const h = hitAt(lx);
    return !!h && h.look === 'diamond' && keyAt(h.i).mine;
  };
  /** A press anywhere else on the row (a tick, a band, another value's moment): the playhead goes to the nearest
   * moment; on the value followed with it picked, the keyframe there is picked out (a second press opens it). */
  const tap = (lx: number) => {
    const h = hitAt(lx);
    // a diamond of the value followed is the responder's (grabs): its press is heard once, on release
    if (!h || (h.look === 'diamond' && keyAt(h.i).mine)) return;
    const k = keyAt(h.i);
    playing.set(false);
    if (k.mine && filtered()) pressKey(k.name, k.t);
    else if (!filtered() && k.here) focusValue(k.name, k.t);
    else seek(k.t);
  };
  const move = (e: GestureResponderEvent) => {
    const d = drag();
    const p = params();
    if (!d || !p || !draggable) return;
    const dx = inContent(e).pageX - x0;
    // under DRAG_PX it is still a press
    if (!moved && Math.abs(dx) < DRAG_PX) return;
    // the value left open before this drag is written as the drag starts
    if (!moved) closeValue();
    moved = true;
    const per = span() / Math.max(1, width());
    const raw = d.t + dx * per;
    const caught = snapping() && Math.abs(raw - playhead()) <= SNAP_PX * per ? playhead() : snapTo(raw, SNAP_PX * per, d.t);
    const val = p.params.find((v) => v.name === d.name);
    const ts = val?.stops?.map((s) => p.start + s.t) ?? [];
    // the playhead follows the keyframe, and the stage shows its value there, before anything is written
    holdStop(keyOf(d, p), keyDrag(ts, d.t, caught, p.fps, p.start, p.end), show);
  };
  const release = () => {
    const d = drag();
    const p = params();
    drag.set(null);
    if (!d || !p) return;
    // a press: on the value followed with it picked, picks the keyframe out (or opens its value); with none picked, on
    // the moment at the playhead, picks its value; else takes the playhead there
    if (!moved) {
      if (pressedMine && filtered()) return pressKey(d.name, d.t);
      if (!filtered() && pressedHere) return focusValue(d.name, d.t);
      return seek(d.t);
    }
    if (frameOf(d.to, p.fps) === frameOf(d.t, p.fps)) {
      cancelStop(keyOf(d, p), show);
      return seek(d.t);
    }
    void dropStop(keyOf(d, p), show);
    seek(d.to);
    if (filtered()) focusMoved(d.name, d.to);
  };
  const cancel = () => {
    const d = drag();
    drag.set(null);
    if (!d || !moved) return;
    const p = params();
    if (p) cancelStop(keyOf(d, p), show);
    seek(d.t);
  };
  const hover = (lx: number) => {
    const h = hitAt(lx);
    hovered.set(h ? h.i : -1);
    cursor.set(h ? POINTER : undefined);
  };
  const hoverLabel = () => {
    const i = hovered();
    if (i < 0 || i >= plan().moments.length) return '';
    const k = keyAt(i);
    if (!k.here) return label(k);
    if (filtered()) return tr('preview.key_press_again', { what: label(k) });
    return tr('preview.key_press_focus', { what: label(k), name: params()?.params.find((x) => x.name === k.name)?.label ?? k.name });
  };
  const ghostLabel = () => {
    const g = ghost();
    if (!g) return '';
    const v = valueOf(g.p, g.x);
    return tr('preview.key_add_here', { t: stamp(playhead() - g.p.start), v: typeof v === 'number' ? String(+v.toFixed(2)) : String(v ?? '') });
  };
  const at = (k: { name: string; t: number }) => {
    const d = drag();
    return d && d.name === k.name && d.t === k.t ? d.to : k.t;
  };
  /** The moment at the playhead as a diamond: worked out again only when the playhead reaches another moment. */
  const hereKey = computed(() => {
    const i = here();
    return i >= 0 ? rowKey(plan(), i, follows(), plan().moments[i]!.frame) : null;
  });

  /** Everything but what follows the playhead: bands, ticks and diamonds in the window. */
  const drawRow = (cx: CanvasRenderingContext2D, w: number) => {
    cx.clearRect(0, 0, w, ROW_H);
    const l = laid();
    const pl = plan();
    const f = follows();
    const fInk = f ? inkOf(f) : (token('muted-foreground') as string);
    const muted = token('muted-foreground') as string;
    const d = drag();
    cx.lineJoin = 'round';
    cx.lineCap = 'round';
    // a band over each run of moments too close to tell apart, with the followed value's line across it
    let run = -1;
    const band = (a: number, b: number) => {
      const xa = Math.max(0, l.xs[a]! - 1),
        xb = Math.min(w, l.xs[b]! + 1);
      let mine = false;
      for (let i = a; i <= b && !mine; i++) mine = f !== null && pl.moments[l.from + i]!.names.includes(f);
      cx.fillStyle = mine ? fInk : muted;
      cx.globalAlpha = 0.16;
      cx.beginPath();
      cx.roundRect(xa, 4, Math.max(2, xb - xa), ROW_H - 8, 4);
      cx.fill();
      cx.globalAlpha = 1;
      const fl = followed();
      const n = Math.max(1, Math.ceil(xb - xa));
      if (!mine || !fl || n < 4) return;
      const t = (px: number) => props.from + (px / Math.max(1, w)) * span() - fl.p.start;
      const vs = fl.sm.sample(t(xa), t(xb), n);
      let lo = Infinity,
        hi = -Infinity;
      for (const v of vs) {
        lo = Math.min(lo, v);
        hi = Math.max(hi, v);
      }
      const y = (v: number) => ROW_H - 7 - ((v - lo) / (hi - lo || 1)) * (ROW_H - 14);
      cx.strokeStyle = fInk;
      cx.lineWidth = 1.25;
      cx.globalAlpha = 0.9;
      cx.beginPath();
      cx.moveTo(xa, y(vs[0]!));
      for (let j = 1; j <= n; j++) cx.lineTo(xa + ((xb - xa) * j) / n, y(vs[j]!));
      cx.stroke();
      cx.globalAlpha = 1;
    };
    for (let i = 0; i <= l.looks.length; i++) {
      const inBand = i < l.looks.length && l.looks[i] === 'band';
      if (inBand && run < 0) run = i;
      if (!inBand && run >= 0) {
        band(run, i - 1);
        run = -1;
      }
    }
    for (let i = 0; i < l.looks.length; i++) {
      const look = l.looks[i]!;
      if (look === 'band') continue;
      const m = pl.moments[l.from + i]!;
      const mine = f !== null && m.names.includes(f);
      if (look === 'tick') {
        cx.strokeStyle = mine ? fInk : muted;
        cx.lineWidth = mine ? 1.5 : 1;
        cx.globalAlpha = mine ? 0.9 : 0.6;
        cx.beginPath();
        cx.moveTo(l.xs[i]!, mine ? 7 : 10);
        cx.lineTo(l.xs[i]!, ROW_H - (mine ? 7 : 10));
        cx.stroke();
        cx.globalAlpha = 1;
        continue;
      }
      const k = rowKey(pl, l.from + i, f, NaN);
      diamond(cx, d && d.name === k.name && d.t === k.t ? x(d.to) : l.xs[i]!, half(mine ? 14 : 10), mine ? fInk : muted, shapeOf(k));
    }
  };
  /** The pointer and playhead highlight the keyframe itself. Inside a band the tick marks its exact time on the curve. */
  const highlight = (cx: CanvasRenderingContext2D, i: number) => {
    const l = laid();
    if (i < l.from || i >= l.to) return;
    const k = rowKey(plan(), i, follows(), NaN);
    const xh = x(at(k));
    const ink = inkOf(k.name);
    if (l.looks[i - l.from] !== 'diamond') {
      cx.strokeStyle = ink;
      cx.lineWidth = 2.5;
      cx.beginPath();
      cx.moveTo(xh, 4);
      cx.lineTo(xh, ROW_H - 4);
      cx.stroke();
      return;
    }
    diamond(cx, xh, half(18), ink, shapeOf(k));
    // outlined, as the diamond icon draws it: a line 2/24 of its size
    cx.strokeStyle = token('foreground') as string;
    cx.lineWidth = 1.5;
    path(cx, xh, half(18) - 0.75, shapeOf(k));
    cx.stroke();
  };
  const drawHere = (cx: CanvasRenderingContext2D, w: number) => {
    cx.clearRect(0, 0, w, ROW_H);
    const current = here();
    const hover = hovered();
    if (hover !== current) highlight(cx, hover);
    highlight(cx, current);
  };

  return (
    <If when={plan().moments.length > 0}>
      {/* the row, and beside it rather than in it the hollow diamond: a press's locationX and position are the pressed
          view's, so a press on the diamond heard by the row read as one at the row's left end, on its first keyframe */}
      <View class="h-7">
        <View
          class="absolute inset-0 rounded-(--radius-sm) bg-surface-container"
          style={{ cursor: cursor() }}
          onLayout={(e) => width.set(e.bounds.size.width)}
          onStartShouldSetResponder={(e) => grabs(e.locationX)}
          onPress={(e) => tap(e.position.x)}
          onResponderGrant={grant}
          onResponderMove={move}
          onResponderRelease={release}
          onResponderTerminate={cancel}
          onMouseMove={(e) => hover(e.position.x)}
          onMouseLeave={() => {
            hovered.set(-1);
            cursor.set(undefined);
          }}
          tooltip={<Hint off={!hoverLabel()}>{hoverLabel()}</Hint>}
          accessibilityLabel={tr('preview.keys_row')}
          accessibilityValue={{ text: tr('preview.keys_count', { n: plan().moments.length }) }}
          testID="playbar-keys"
        >
          <Canvas class="absolute inset-0" style={{ pointerEvents: 'none' }} draw={(cx, size) => drawRow(cx, size.width)} testID="playbar-keys-canvas" />
          <Canvas class="absolute inset-0" style={{ pointerEvents: 'none' }} draw={(cx, size) => drawHere(cx, size.width)} />
          {/* each diamond drawn, as an empty view over it: its words for screen readers, its testID for tests */}
          <Each of={diamonds()} key={(k) => `${k.frame}:${k.name}:${k.mine}`}>
            {(k) => (
              <View
                class="absolute"
                style={{ left: x(at(k())) - HIT / 2, top: 2, width: HIT, height: HIT, pointerEvents: 'none' }}
                accessibilityLabel={label(k())}
                testID={`playbar-key-${k().frame}`}
              >
                <If when={k().mine}>
                  <View class="absolute inset-0" testID={`playbar-key-${k().frame}-${k().name}`} />
                </If>
              </View>
            )}
          </Each>
          {/* the moment at the playhead, however it is drawn */}
          <If when={hereKey()}>
            <View
              class="absolute"
              style={{ left: x(at(hereKey()!)) - HIT / 2, top: 2, width: HIT, height: HIT, pointerEvents: 'none' }}
              testID={focusedKey() ? `playbar-key-${hereKey()!.frame}-focus` : `playbar-key-${hereKey()!.frame}-here`}
            />
          </If>
          <If when={focusedKey()}>
            <KeyPopover left={x(focusedKey()!.p.start + focusedKey()!.s.t) - HIT / 2} size={HIT} />
          </If>
        </View>
        {/* the picked value has no keyframe at the playhead: a hollow diamond there adds one (key-edit.ts) */}
        <If when={ghost() && playhead() >= props.from - 1e-3 && playhead() <= props.to + 1e-3}>
          <Press
            class="absolute items-center justify-center rounded-(--radius-xs) hover:bg-accent"
            style={{ left: x(playhead()) - HIT / 2, top: 2, width: HIT, height: HIT, cursor: POINTER }}
            onPress={addGhost}
            accessibilityLabel={ghostLabel()}
            tooltip={<Hint>{ghostLabel()}</Hint>}
            testID="playbar-key-ghost"
          >
            <Icon name="diamond" size={16} tone={PARAM_LOOK[lookOf(ghost()!.p, ghost()!.x.name)].ink} />
          </Press>
        </If>
      </View>
    </If>
  );
}

/** Half a keyframe at x, centred on the row, `r` from its centre to its top: the left half (dir -1) or the right (1),
 * as the key icons draw it (core/key-shape.ts): a point (linear), a notch (eased), a flat side (hold), a round one
 * (smooth). In units of the icons' 24-point box, whose halves stand 8.5 from the middle. */
function halfKey(cx: CanvasRenderingContext2D, x: number, r: number, side: KeySide, dir: -1 | 1) {
  const y = ROW_H / 2;
  const u = r / 8.5;
  const p = (dx: number, dy: number) => [x + dir * dx * u, y + dy * u] as const;
  if (side === 'smooth') return cx.arc(x, y, r, -Math.PI / 2, Math.PI / 2, dir < 0);
  if (side === 'eased') {
    // the notch's inner corner rounded through, as the icons draw it
    cx.moveTo(...p(0, -8.5));
    cx.lineTo(...p(7.8, -8.5));
    cx.lineTo(...p(3.88, -2.55));
    cx.quadraticCurveTo(...p(2.2, 0), ...p(3.88, 2.55));
    cx.lineTo(...p(7.8, 8.5));
    return cx.lineTo(...p(0, 8.5));
  }
  const pts = side === 'linear' ? [p(0, -8.5), p(8.5, 0), p(0, 8.5)] : [p(0, -8.5), p(7.8, -8.5), p(7.8, 8.5), p(0, 8.5)];
  cx.moveTo(...pts[0]!);
  for (const q of pts.slice(1)) cx.lineTo(...q);
}
/** A keyframe's outline: both its halves. */
function path(cx: CanvasRenderingContext2D, x: number, r: number, shape: KeyShape = SHARP) {
  cx.beginPath();
  halfKey(cx, x, r, shape.in, -1);
  cx.closePath();
  halfKey(cx, x, r, shape.out, 1);
  cx.closePath();
}
/** A keyframe filled: its left half in full, its right half lighter, each rounded at its corners and kept to its side. */
function diamond(cx: CanvasRenderingContext2D, x: number, r: number, ink: string, shape: KeyShape = SHARP) {
  r -= 0.6;
  cx.fillStyle = ink;
  cx.strokeStyle = ink;
  cx.lineJoin = 'round';
  cx.lineWidth = (2.2 * r) / 8.5;
  for (const dir of [-1, 1] as const) {
    cx.save();
    cx.beginPath();
    cx.rect(dir < 0 ? x - 2 * r : x, 0, 2 * r, ROW_H);
    cx.clip();
    cx.globalAlpha = dir < 0 ? 1 : 0.55;
    cx.beginPath();
    halfKey(cx, x, r, dir < 0 ? shape.in : shape.out, dir);
    cx.closePath();
    cx.fill();
    cx.stroke();
    cx.restore();
  }
}
const SHARP: KeyShape = { in: 'linear', out: 'linear' };

/** The magnet in an element's tab with keyframes: turns snapping on and off. */
export function SnapToggle() {
  return (
    <If when={marks().length > 0}>
      <IconButton
        icon="magnet"
        size="sm"
        selected={snapping()}
        label={snapping() ? tr('preview.snap_on') : tr('preview.snap_off')}
        onPress={() => setParamsView({ snap: !snapping() })}
        testID="snap-toggle"
      />
    </If>
  );
}
