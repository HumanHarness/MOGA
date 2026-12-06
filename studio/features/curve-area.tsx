// The curve area under the preview's play bar, in an element's tab: the curve of the one value picked by its chip, its
// time lined up point for point with the track above (trackBox), drawn with the engine's own maths (curve-maths.ts). A
// button on the row of controls under the track opens and closes it (kept on this device, params.tsx curvesOpen); with 全部 or
// no value picked it stays shut. Its header is one row of fixed height: 数值曲线 / 速度曲线 on the left (a colour has
// only speed), 二次 / 三次 and 曲线预设 on the right. On the plot the keyframes are points that are pressed, never
// dragged: a press picks one and takes the playhead there; a box drawn on empty space picks several. The curve into the
// picked keyframes (with none picked, the one at the playhead) shows its speed-curve handles; a handle dragged changes
// that curve live and writes it, the same to every picked speed curve, as one change when let go (set_param ts, ease).
// Springs and named curves have no handles: a preset replaces them (curve-presets-pop.tsx).
import { Canvas, computed, signal, token, View, type GestureResponderEvent } from 'nsh';
import type { Tokens } from '../../core/types.ts';
import { t as tr } from 'nsh/i18n';
import { playhead, playing } from '../store';
import { IconButton } from '../ui/button';
import { Segmented } from '../ui/tabs';
import { PARAM_LOOK } from '../ui/param-look';
import { POINTER, PRECISE, dragCursor, type Cursor } from '../ui/cursors';
import { inContent } from '../ui/zoom';
import { seek } from './feedback';
import { layerFocus } from './layer-focus';
import { tokenList } from './choices';
import { barEnd, barFrom, trackBox } from './preview-time';
import { curvesOpen, easeStop, easeStops, filtered, frameOf, lookOf, momentOf, params, row, setParamsView } from './params';
import {
  activeStops,
  bezOf,
  dragged,
  inBox,
  isQuad,
  niceTicks,
  plot,
  progressAt,
  quadOf,
  segFrame,
  toSegment,
  specInto,
  toQuad,
  tokenMap,
  valueAt,
  viewsOf,
  yRange,
  type Bez,
  type CurveStop,
  type CurveView,
  type Handle,
} from './curve-maths';
import { CurvePresets } from './curve-presets-pop';

/** The plot's height (points), and the room above and under the curve inside it. */
const PLOT_H = 232;
const TOP = 18;
const BOTTOM = PLOT_H - 18;
/** How near (points) a press must come to a handle or a keyframe's point to take it. */
const HANDLE_HIT = 12;
const POINT_HIT = 11;
/** How near (points) a press must come to the line from a keyframe to its handle to take that handle: a band 12 wide. */
const LINE_HIT = 6;

/** The value the curve area shows, with its keyframes: the picked chip's, in an element's tab, when it has a move. */
export const curveParam = computed(() => {
  const p = params();
  const name = filtered();
  const x = p && name ? p.params.find((q) => q.name === name) : undefined;
  return p && x?.stops && x.stops.length > 1 ? { p, x, key: `${p.element}#${x.name}` } : null;
});

/** The button that opens and shuts the curve area, on the row of controls under the track: shut and not pressable with
 * 全部 or a value without a move. */
export function CurveToggle() {
  return (
    <If when={shown()}>
      <IconButton
        icon="spline"
        size="sm"
        selected={open()}
        disabled={!curveParam()}
        label={!curveParam() ? tr('curve.toggle_off') : open() ? tr('curve.toggle_close') : tr('curve.toggle_open')}
        onPress={() => setParamsView({ curves: !open() })}
        testID="curve-toggle"
      />
    </If>
  );
}

/** The curve area itself, right under the track, when it is open. */
export function CurveArea() {
  return (
    <If when={shown() && open()}>
      <CurvePanel />
    </If>
  );
}

const shown = () => row().keys.length > 0 && !!layerFocus();
const open = () => curvesOpen() && !!curveParam();

/** A drag on the plot: a handle of one keyframe's curve, or a box drawn from empty space. */
/** A handle held by its dot or its line: `off`, where the handle is from the pointer, kept as it moves (a line taken far
 * from the dot moves the handle by as much as the pointer, never jumps it under the pointer). */
type Drag = { kind: 'handle'; i: number; which: Handle; bez: Bez; off: [number, number] } | { kind: 'box' };

function CurvePanel() {
  const width = signal(0);
  const view = signal<CurveView>('value');
  /** The keyframes picked (their places in the value's list), for the value they were picked on. */
  const picks = signal<{ key: string; ids: number[] }>({ key: '', ids: [] });
  /** A speed curve being dragged, drawn until the change it writes is back: the keyframes it goes into and the curve. */
  const draft = signal<{ ts: number[]; ease: Bez } | null>(null);
  /** The scale held while a handle is dragged, so the plot does not move under the pointer. */
  const frozen = signal<[number, number] | null>(null);
  const box = signal<{ x0: number; y0: number; x1: number; y1: number } | null>(null);
  /** 二次 or 三次 as last pressed, for the keyframes it was pressed on (none: what their curves are). */
  const quadPick = signal<{ key: string; quad: boolean } | null>(null);
  const cursor = signal<Cursor>(PRECISE);

  const cur = () => curveParam();
  const stops = computed<CurveStop[]>(() => {
    const c = cur();
    const d = draft();
    const all = c?.x.stops ?? [];
    return d ? all.map((s) => (d.ts.some((t) => Math.abs(t - s.t) < 1e-6) ? { ...s, ease: d.ease } : s)) : all;
  });
  const tokens = computed(() => tokenMap(tokenList(layerFocus()?.composition ?? '')));
  const views = () => viewsOf(stops());
  const shownView = (): CurveView => (views().includes(view()) ? view() : 'speed');
  const ids = () => (picks().key === cur()?.key ? picks().ids : []);
  const active = computed(() => {
    const c = cur();
    return c ? activeStops(stops(), ids(), frameOf(momentOf(c.p), c.p.fps), c.p.fps) : [];
  });
  const beziers = () => active().filter((i) => bezOf(stops()[i]!.ease));
  const quadKey = () => `${cur()?.key}:${active().join(',')}`;
  const quad = () => {
    const q = quadPick();
    if (q && q.key === quadKey()) return q.quad;
    const bz = beziers();
    return bz.length > 0 && bz.every((i) => isQuad(bezOf(stops()[i]!.ease)!));
  };
  const ink = () => {
    const c = cur();
    return c ? (token(PARAM_LOOK[lookOf(c.p, c.x.name)].ink) as string) : (token('primary') as string);
  };

  /** Where everything is drawn: the plot's frame, each keyframe's point, and the handles shown. */
  const geo = computed<Geo | null>(() => {
    const c = cur();
    const tb = trackBox();
    if (!c) return null;
    const s = stops();
    const v = shownView();
    const from = barFrom() - c.p.start;
    const to = barEnd(tb.d) - c.p.start;
    const range = frozen() ?? yRange(s, v, tokens(), [from, to]);
    const pl = plot({
      left: tb.x,
      width: tb.w,
      from,
      to,
      top: TOP,
      bottom: BOTTOM,
      range,
    });
    const points = s.map((q, i) => ({
      i,
      x: pl.x(q.t),
      y: v === 'value' ? pl.y(Number(q.v)) : pl.y(i === 0 ? 0 : progressAt(s, i, q.t, tokens())),
    }));
    const handles: {
      i: number;
      which: Handle;
      x: number;
      y: number;
      ax: number;
      ay: number;
    }[] = [];
    for (const i of beziers()) {
      const f = segFrame(s, i, v, pl);
      const b = bezOf(s[i]!.ease)!;
      if (!f) continue;
      const [x0, y0] = f.px(0, 0);
      const [x3, y3] = f.px(1, 1);
      if (quad()) {
        const [qx, qy] = f.px(...quadOf(b));
        handles.push({ i, which: 'q', x: qx, y: qy, ax: x0, ay: y0 });
      } else {
        const [x1, y1] = f.px(b[0], b[1]);
        const [x2, y2] = f.px(b[2], b[3]);
        handles.push({ i, which: '1', x: x1, y: y1, ax: x0, ay: y0 }, { i, which: '2', x: x2, y: y2, ax: x3, ay: y3 });
      }
    }
    return { c, s, v, pl, from, to, range, points, handles };
  });

  // ---- the pointer
  let x0 = 0,
    y0 = 0,
    lx = 0,
    ly = 0;
  let drag: Drag | null = null;
  const nearest = <T extends { x: number; y: number }>(list: T[], x: number, y: number, reach: number) => {
    let best: T | null = null,
      d = reach;
    for (const q of list) {
      const e = Math.hypot(q.x - x, q.y - y);
      if (e <= d) {
        d = e;
        best = q;
      }
    }
    return best;
  };
  /** The handle whose line (from its keyframe to it) passes nearest (x, y), within LINE_HIT. */
  const onLine = <T extends { x: number; y: number; ax: number; ay: number }>(list: T[], x: number, y: number) => {
    let best: T | null = null,
      d = LINE_HIT;
    for (const q of list) {
      const e = toSegment(x, y, q.ax, q.ay, q.x, q.y);
      if (e <= d) {
        d = e;
        best = q;
      }
    }
    return best;
  };
  const grant = (e: GestureResponderEvent) => {
    const g = geo();
    if (!g) return;
    const p = inContent(e);
    [x0, y0, lx, ly] = [p.pageX, p.pageY, e.locationX, e.locationY];
    playing.set(false);
    const hold = (h: Geo['handles'][number]) => {
      drag = {
        kind: 'handle',
        i: h.i,
        which: h.which,
        bez: bezOf(g.s[h.i]!.ease)!,
        off: [h.x - lx, h.y - ly],
      };
      frozen.set(g.range);
      cursor.set(dragCursor(true));
    };
    const h = nearest(g.handles, lx, ly, HANDLE_HIT);
    if (h) return hold(h);
    const pt = nearest(g.points, lx, ly, POINT_HIT);
    if (pt) {
      drag = null;
      picks.set({ key: g.c.key, ids: [pt.i] });
      seek(g.c.p.start + g.s[pt.i]!.t);
      return;
    }
    // the line from a keyframe to its handle takes the handle too, so one dragged out of sight can be taken back
    const line = onLine(g.handles, lx, ly);
    if (line) return hold(line);
    drag = { kind: 'box' };
    box.set({ x0: lx, y0: ly, x1: lx, y1: ly });
  };
  const move = (e: GestureResponderEvent) => {
    const g = geo();
    if (!g || !drag) return;
    const p = inContent(e);
    const x = lx + p.pageX - x0,
      y = ly + p.pageY - y0;
    if (drag.kind === 'box') {
      const b = { ...box()!, x1: x, y1: y };
      box.set(b);
      picks.set({ key: g.c.key, ids: inBox(g.points, b) });
      return;
    }
    const f = segFrame(g.s, drag.i, g.v, g.pl);
    if (!f) return;
    const ease = dragged(drag.bez, drag.which, ...f.uy(x + drag.off[0], y + drag.off[1]));
    // the same curve into every picked speed curve, the dragged one always among them
    const into = new Set([...beziers(), drag.i]);
    draft.set({ ts: [...into].map((i) => g.s[i]!.t), ease });
  };
  const release = () => {
    const c = cur();
    const d = draft();
    const was = drag;
    drag = null;
    cursor.set(PRECISE);
    if (was?.kind === 'box') {
      const b = box();
      box.set(null);
      // a press on empty space, not a box: nothing picked
      if (b && Math.hypot(b.x1 - b.x0, b.y1 - b.y0) < 3) picks.set({ key: c?.key ?? '', ids: [] });
      return;
    }
    if (!c || !d) return frozen.set(null);
    const done = () => {
      draft.set(null);
      frozen.set(null);
    };
    void (easeStops(c.x.name, d.ts, d.ease) ?? Promise.resolve()).then(done, done);
  };
  const hover = (x: number, y: number) => {
    const g = geo();
    if (!g || drag) return;
    cursor.set(
      nearest(g.handles, x, y, HANDLE_HIT)
        ? dragCursor(false)
        : nearest(g.points, x, y, POINT_HIT)
          ? POINTER
          : onLine(g.handles, x, y)
            ? dragCursor(false)
            : PRECISE,
    );
  };

  /** 二次: each picked speed curve made quadratic (one change per distinct result); 三次: its two handles again. */
  const setQuad = (q: boolean) => {
    const c = cur();
    if (!c) return;
    quadPick.set({ key: quadKey(), quad: q });
    if (!q) return;
    const groups = new Map<string, { ease: Bez; ts: number[] }>();
    for (const i of beziers()) {
      const b = bezOf(stops()[i]!.ease)!;
      if (isQuad(b)) continue;
      const ease = toQuad(b);
      const g = groups.get(ease.join()) ?? { ease, ts: [] };
      g.ts.push(stops()[i]!.t);
      groups.set(ease.join(), g);
    }
    let chain: Promise<unknown> = Promise.resolve();
    for (const g of groups.values()) chain = chain.then(() => (g.ts.length === 1 ? easeStop(c.x.name, g.ts[0]!, g.ease) : easeStops(c.x.name, g.ts, g.ease)));
  };

  return (
    <View class="rounded-(--radius-lg) bg-surface-container-low" testID="curve-panel">
      {/* one row of fixed height: nothing in it grows, wraps or comes and goes */}
      <View class="h-11 flex-row items-center gap-(--space-2) px-(--space-3)">
        <Segmented
          value={shownView()}
          items={views().map((v) => ({
            value: v,
            label: tr(v === 'value' ? 'curve.view_value' : 'curve.view_speed'),
          }))}
          onChange={(v) => view.set(v)}
          testID="curve-view"
        />
        <View class="flex-1" />
        <View class={beziers().length ? '' : 'opacity-40'} style={beziers().length ? undefined : { pointerEvents: 'none' }} testID="curve-degree-box">
          <Segmented
            value={quad() ? 'quad' : 'cubic'}
            items={[
              { value: 'quad', label: tr('curve.quad') },
              { value: 'cubic', label: tr('curve.cubic') },
            ]}
            onChange={(v) => setQuad(v === 'quad')}
            testID="curve-degree"
          />
        </View>
        <CurvePresets name={() => cur()?.x.name ?? null} stops={stops} active={active} tokens={tokens} />
      </View>
      <View
        style={{ height: PLOT_H, cursor: cursor() }}
        onLayout={(e) => width.set(e.bounds.size.width)}
        onStartShouldSetResponder={() => true}
        onResponderGrant={grant}
        onResponderMove={move}
        onResponderRelease={release}
        onResponderTerminate={release}
        onMouseMove={(e) => hover(e.position.x, e.position.y)}
        accessibilityLabel={tr('curve.area')}
        testID="curve-plot"
      >
        <Plot geo={geo} ink={ink} tokens={tokens} active={active} picked={ids} box={box} width={width} />
        {/* where each keyframe's point and each handle is, and the plot's empty top corner, for tests and the guide's pointer */}
        <View class="absolute h-px w-px" style={{ left: trackBox().x + 4, top: 4, pointerEvents: 'none' }} testID="curve-plot-corner" />
        {(geo()?.points ?? []).map((q) => (
          <View class="absolute h-px w-px" style={{ left: q.x, top: q.y, pointerEvents: 'none' }} testID={`curve-point-${q.i}`} />
        ))}
        {(geo()?.handles ?? []).map((h) => (
          <View class="absolute h-px w-px" style={{ left: h.x, top: h.y, pointerEvents: 'none' }} testID={`curve-handle-${h.i}-${h.which}`} />
        ))}
        {(geo()?.handles ?? []).map((h) => (
          <View
            class="absolute h-px w-px"
            style={{ left: h.ax + (h.x - h.ax) * 0.5, top: h.ay + (h.y - h.ay) * 0.5, pointerEvents: 'none' }}
            testID={`curve-handle-line-${h.i}-${h.which}`}
          />
        ))}
      </View>
    </View>
  );
}

type Geo = {
  c: NonNullable<ReturnType<typeof curveParam>>;
  s: CurveStop[];
  v: CurveView;
  pl: ReturnType<typeof plot>;
  from: number;
  to: number;
  range: [number, number];
  points: { i: number; x: number; y: number }[];
  handles: {
    i: number;
    which: Handle;
    x: number;
    y: number;
    ax: number;
    ay: number;
  }[];
};

/** The plot itself, on a canvas: the seconds and the value's scale, the curve, the moves picked filled under, the
 * handles, each keyframe's point, the playhead and the box being drawn. */
function Plot(props: {
  geo: () => Geo | null;
  ink: () => string;
  tokens: () => Tokens;
  active: () => number[];
  picked: () => number[];
  box: () => { x0: number; y0: number; x1: number; y1: number } | null;
  width: () => number;
}) {
  return (
    <Canvas
      class="absolute inset-0"
      style={{ pointerEvents: 'none' }}
      testID="curve-canvas"
      draw={(cx, size) => {
        cx.clearRect(0, 0, size.width, size.height);
        const g = props.geo();
        if (!g) return;
        const ink = props.ink();
        const faint = token('muted-foreground') as string;
        const muted = token('muted-foreground') as string;
        const { pl, s, v } = g;
        const tokens = props.tokens();
        const xa = pl.x(g.from),
          xb = pl.x(g.to);
        const at = (t: number) => pl.x(t);
        // seconds: a line each half second of the element's own clock, stronger on whole ones
        cx.lineWidth = 1;
        for (let t = Math.ceil(g.from * 2) / 2; t <= g.to + 1e-6; t += 0.5) {
          cx.strokeStyle = faint;
          cx.globalAlpha = Math.abs(t - Math.round(t)) < 1e-6 ? 0.16 : 0.07;
          cx.beginPath();
          cx.moveTo(at(t), TOP - 8);
          cx.lineTo(at(t), BOTTOM + 6);
          cx.stroke();
        }
        // the value's scale, its labels in the room left of the track (inside it when there is none)
        const ticks = v === 'value' ? niceTicks(g.range[0], g.range[1]) : [0, 0.5, 1];
        const step = ticks.length > 1 ? ticks[1]! - ticks[0]! : 1;
        const places = Math.max(0, Math.ceil(-Math.log10(step) + 1e-9));
        const unit = g.c.x.unit ?? '';
        const outside = xa >= 40;
        const labels: { text: string; y: number }[] = [];
        for (const t of ticks) {
          const y = pl.y(t);
          cx.globalAlpha = v === 'speed' && t !== 0.5 ? 0.25 : 0.12;
          cx.strokeStyle = faint;
          cx.setLineDash(v === 'speed' && t !== 0.5 ? [3, 3] : []);
          cx.beginPath();
          cx.moveTo(xa, y);
          cx.lineTo(xb, y);
          cx.stroke();
          cx.setLineDash([]);
          cx.globalAlpha = 1;
          labels.push({ text: v === 'value' ? `${+t.toFixed(places)}${unit}` : `${Math.round(t * 100)}%`, y });
        }
        // the scale's labels: inside the track each on a chip of the panel's colour, so the grid does not cross it; the
        // curve, the points and the handles are drawn over them
        cx.font = '10px system-ui';
        cx.fontVariantNumeric = 'tabular-nums';
        cx.textBaseline = 'middle';
        cx.textAlign = outside ? 'right' : 'left';
        for (const l of labels) {
          if (!outside) {
            cx.fillStyle = token('surface-container-low') as string;
            cx.globalAlpha = 0.85;
            cx.fillRect(xa + 2, l.y - 7, l.text.length * 6 + 6, 14);
            cx.globalAlpha = 1;
          }
          cx.fillStyle = muted;
          cx.fillText(l.text, outside ? xa - 8 : xa + 5, l.y);
        }
        cx.strokeStyle = ink;
        cx.fillStyle = ink;
        const active = new Set(props.active());
        const line = (pts: [number, number][], w: number, dash: number[] = []) => {
          if (pts.length < 2) return;
          cx.lineWidth = w;
          cx.setLineDash(dash);
          cx.beginPath();
          cx.moveTo(pts[0]![0], pts[0]![1]);
          for (const [x, y] of pts.slice(1)) cx.lineTo(x, y);
          cx.stroke();
          cx.setLineDash([]);
        };
        const sample = (a: number, b: number, y: (t: number) => number, px = 1.5) => {
          const out: [number, number][] = [];
          const x1 = at(b);
          for (let x = at(a); x <= x1 + 0.01; x += px) out.push([Math.min(x, x1), y(pl.t(Math.min(x, x1)))]);
          return out;
        };
        const fill = (pts: [number, number][], base: number, alpha: number) => {
          if (pts.length < 2) return;
          cx.globalAlpha = alpha;
          cx.beginPath();
          cx.moveTo(pts[0]![0], base);
          for (const [x, y] of pts) cx.lineTo(x, y);
          cx.lineTo(pts.at(-1)![0], base);
          cx.closePath();
          cx.fill();
          cx.globalAlpha = 1;
        };
        cx.lineJoin = 'round';
        cx.lineCap = 'round';
        if (v === 'value') {
          const y = (t: number) => pl.y(valueAt(s, t, tokens));
          for (const i of active) fill(sample(s[i - 1]!.t, s[i]!.t, y), BOTTOM, 0.1);
          // held before the first keyframe
          line(
            [
              [xa, pl.y(Number(s[0]!.v))],
              [at(s[0]!.t), pl.y(Number(s[0]!.v))],
            ],
            1.6,
            [3, 4],
          );
          line(sample(s[0]!.t, Math.max(g.to, s.at(-1)!.t), y), 2);
          for (const i of active) line(sample(s[i - 1]!.t, s[i]!.t, y), 3.6);
        } else {
          for (let i = 1; i < s.length; i++) {
            const a = s[i - 1]!.t,
              b = s[i]!.t;
            const spec = specInto(s, i, tokens);
            const p = (t: number) => progressAt(s, i, t, tokens, spec);
            // its speed, filled under: how fast the move goes at each moment, scaled to the move's own peak
            const h = (b - a) / 400;
            const speed = sample(a, b, (t) => Math.abs(p(Math.min(b, t + h)) - p(Math.max(a, t - h))));
            const peak = Math.max(1e-9, ...speed.map(([, q]) => q));
            fill(
              speed.map(([x, q]) => [x, pl.y((q / peak) * 0.9)]),
              pl.y(0),
              active.has(i) ? 0.22 : 0.1,
            );
            line(
              sample(a, b, (t) => pl.y(p(t))),
              active.has(i) ? 3.6 : 2,
            );
          }
        }
        // the handles of the curves being edited
        for (const h of g.handles) {
          cx.globalAlpha = 1;
          if (h.which === 'q') {
            const i = h.i;
            const f = segFrame(s, i, v, pl)!;
            const [x3, y3] = f.px(1, 1);
            line(
              [
                [h.ax, h.ay],
                [h.x, h.y],
                [x3, y3],
              ],
              1.3,
              [4, 3],
            );
          } else
            line(
              [
                [h.ax, h.ay],
                [h.x, h.y],
              ],
              1.4,
            );
          cx.fillStyle = token('card') as string;
          cx.beginPath();
          cx.arc(h.x, h.y, 6, 0, Math.PI * 2);
          cx.fill();
          cx.lineWidth = 2.2;
          cx.stroke();
          cx.fillStyle = ink;
          cx.beginPath();
          cx.arc(h.x, h.y, 2, 0, Math.PI * 2);
          cx.fill();
        }
        // each keyframe's point: a diamond, filled when picked or edited
        const picked = new Set(props.picked());
        for (const q of g.points) {
          const on = active.has(q.i) || picked.has(q.i);
          cx.beginPath();
          cx.moveTo(q.x, q.y - 6);
          cx.lineTo(q.x + 6, q.y);
          cx.lineTo(q.x, q.y + 6);
          cx.lineTo(q.x - 6, q.y);
          cx.closePath();
          cx.fillStyle = on ? ink : (token('card') as string);
          cx.fill();
          cx.lineWidth = on ? 1.6 : 2;
          cx.strokeStyle = on ? (token('foreground') as string) : ink;
          cx.stroke();
        }
        // the playhead, and in value view where the value is there
        const t = playhead() - g.c.p.start;
        const xp = at(t);
        if (xp >= xa - 1 && xp <= xb + 1) {
          cx.strokeStyle = token('primary') as string;
          cx.lineWidth = 2;
          cx.beginPath();
          cx.moveTo(xp, 0);
          cx.lineTo(xp, PLOT_H);
          cx.stroke();
          if (v === 'value') {
            cx.fillStyle = token('primary') as string;
            cx.beginPath();
            cx.arc(xp, pl.y(valueAt(s, t, tokens)), 4, 0, Math.PI * 2);
            cx.fill();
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
        props.width();
      }}
    />
  );
}
