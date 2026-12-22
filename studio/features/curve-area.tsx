// The curve area under the preview's play bar, in an element's tab: the curve of the one value picked by its chip, its
// time lined up point for point with the track above (trackBox), drawn with the engine's own maths (curve-maths.ts). A
// button on the row of controls under the track opens and closes it (kept on this device, params.tsx curvesOpen); with 全部 or
// no value picked it stays shut. Its header is one row of fixed height: 数值曲线 / 速度曲线 on the left (a colour has
// only speed), 二次 / 三次 and 曲线预设 on the right. On the plot the keyframes are points that are pressed, never
// dragged: a press picks one and takes the playhead there; a box drawn on empty space picks several. The curve into the
// picked keyframes (with none picked, the one at the playhead) shows its speed-curve handles; a handle dragged changes
// that curve live and writes it, the same to every picked speed curve, as one change when let go (set_param ts, ease).
// Springs and named curves have no handles: a preset replaces them (curve-presets-pop.tsx).
//
// A value can hold thousands of keyframes (a camera path baked to one every frame), so the plot is drawn as a long
// list is: only what the window the bar shows (preview-time.ts viewRange) holds, the curve read once per pixel from
// the keyframes compiled (curve-maths.ts samplerOf) and its scale taken from those reads. Each keyframe's point is a
// diamond where it has 12 points of room, a dot down to 3, and none under that, where the curve alone shows them. What
// is worked out from the keyframes and the window is kept until they change; the playhead and the box being drawn are
// on a canvas of their own over the plot, so a playhead that moves draws only that canvas again.
import { Canvas, computed, signal, Text, token, View, type GestureResponderEvent, type PinchEvent, type WheelEvent } from 'nsh';
import { t as tr } from 'nsh/i18n';
import { playing } from '../store';
import { IconButton } from '../ui/button';
import { Segmented } from '../ui/tabs';
import { PARAM_LOOK } from '../ui/param-look';
import { POINTER, PRECISE, dragCursor, type Cursor } from '../ui/cursors';
import { inContent } from '../ui/zoom';
import { valueFocus } from './adjusted';
import { tokenList } from './choices';
import { holdCurve } from './held-keys';
import { curveParam, previewSource, type CurveSource } from './curve-source';
import { isWhole } from './time-view';
import { handDrag, PLOT_PAD, plotPinch, plotWheel, type Frame as ZoomFrame, type Range } from './curve-zoom';
import { hand, HeightGrip, overCurve, Overlay, ZoomTools } from './curve-tools';
import { bind } from '../scope';
import { curvesOpen, easeStop, easeStops, frameOf, lookOf, momentOf, rowPlanned, setParamsView, stopHere } from './params';
import { lookAt, type RowLook } from './param-looks';
import {
  activeStops,
  bezOf,
  dragged,
  inBox,
  isQuad,
  niceTicks,
  plot,
  quadOf,
  sameIds,
  samplerOf,
  segFrame,
  shownStops,
  toSegment,
  toQuad,
  tokenMap,
  viewsOf,
  yRange,
  type Bez,
  type CurveStop,
  type CurveView,
  type Handle,
  type Plot as PlotFrame,
} from './curve-maths';
import { CurvePresets } from './curve-presets-pop';
import { drawGhost, KeySmooth, type FitGhost } from './key-smooth-pop';

/** The room above the curve inside the plot, and under it (the plot's height is its source's). */
const TOP = PLOT_PAD;
/** How near (points) a press must come to a handle or a keyframe's point to take it. */
const HANDLE_HIT = 12;
const POINT_HIT = 11;
/** How near (points) a press must come to the line from a keyframe to its handle to take that handle: a band 12 wide. */
const LINE_HIT = 6;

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
      <CurvePanel src={previewSource} />
    </If>
  );
}

const shown = () => rowPlanned().moments.length > 0 && !!valueFocus();
const open = () => curvesOpen() && !!curveParam();

/** A drag on the plot: a handle of one keyframe's curve, or a box drawn from empty space. */
/** A handle held by its dot or its line: `off`, where the handle is from the pointer, kept as it moves (a line taken far
 * from the dot moves the handle by as much as the pointer, never jumps it under the pointer). */
type Drag =
  | { kind: 'handle'; i: number; which: Handle; bez: Bez; off: [number, number] }
  | { kind: 'box' }
  | { kind: 'hand'; view: { from: number; to: number }; r: Range };

/** A keyframe's point on the plot: where it is drawn and how (a diamond, a dot, or nothing where it is too dense). */
type Point = { i: number; x: number; y: number; look: RowLook };
type HandleAt = { i: number; which: Handle; x: number; y: number; ax: number; ay: number };
/** The window the plot shows (seconds from the element's start) and where the track runs (its left and width). */
type Win = { from: number; to: number; left: number; width: number };
const sameWin = (a: Win | null, b: Win | null) => a === b || (!!a && !!b && a.from === b.from && a.to === b.to && a.left === b.left && a.width === b.width);

export function CurvePanel(props: { src: CurveSource }) {
  const src = props.src;
  const BOTTOM = () => src.height() - PLOT_PAD;
  const width = signal(0);
  const view = signal<CurveView>('value');
  /** The keyframes picked (their places in the value's list), for the value they were picked on. */
  const picks = signal<{ key: string; ids: number[] }>({ key: '', ids: [] });
  const ghost = signal<FitGhost | null>(null); // the fit 平滑 would write, drawn over the curve while its popover is open
  /** A speed curve being dragged, drawn until the change it writes is back: the keyframes it goes into and the curve. */
  const draft = signal<{ ts: number[]; ease: Bez } | null>(null);
  /** The scale held while a handle is dragged, so the plot does not move under the pointer. */
  const frozen = signal<[number, number] | null>(null);
  const box = signal<{ x0: number; y0: number; x1: number; y1: number } | null>(null);
  /** 二次 or 三次 as last pressed, for the keyframes it was pressed on (none: what their curves are). */
  const quadPick = signal<{ key: string; quad: boolean } | null>(null);
  const cursor = signal<Cursor>(PRECISE);
  /** The values the plot was zoomed or moved to (curve-zoom.ts), for the value and view it was set on; none: its own. */
  const valueZoom = signal<{ key: string; r: Range } | null>(null);
  const panning = signal(false);

  const cur = () => src.cur();
  const stops = computed<CurveStop[]>(() => {
    const c = cur();
    const d = draft();
    let all = c?.x.stops ?? [];
    // a value being tuned and not yet written (a keyframe's open value, or the value's row at its keyframe): its
    // keyframe at the playhead takes it at once, so the curve moves with the stage
    const tuned = c ? src.tuned(c) : undefined;
    const here = c && tuned !== undefined ? stopHere(c.p, c.x) : undefined;
    if (here) all = all.map((s) => (s === here ? { ...s, v: tuned } : s));
    return d ? all.map((s) => (d.ts.some((t) => Math.abs(t - s.t) < 1e-6) ? { ...s, ease: d.ease } : s)) : all;
  });
  const tokens = computed(() => tokenMap(tokenList(src.target()?.composition ?? '')));
  /** The keyframes compiled: once per change of them (or of the tokens), whatever the playhead does. */
  const sm = computed(() => samplerOf(stops(), tokens()));
  const views = () => viewsOf(stops());
  const shownView = (): CurveView => (views().includes(view()) ? view() : 'speed');
  const ids = computed(() => (picks().key === cur()?.key ? picks().ids : []), { equals: sameIds });
  /** The keyframes the edit acts on: with none picked the one at the playhead, so this follows the playhead, but only
   * changes (and what hangs on it is worked out again) when the playhead reaches another keyframe. */
  const active = computed(
    () => {
      const c = cur();
      return c ? activeStops(stops(), ids(), frameOf(momentOf(c.p), c.p.fps), c.p.fps) : [];
    },
    { equals: sameIds },
  );
  const beziers = computed(() => active().filter((i) => bezOf(stops()[i]!.ease)), { equals: sameIds });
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

  // ---- what is drawn: each part worked out from what it needs, none of it from the playhead
  /** The window the plot shows, lined up with the track. */
  const win = computed<Win | null>(
    () => {
      const c = cur();
      if (!c) return null;
      const tb = src.track();
      const v = src.view();
      return { from: v.from - c.p.start, to: v.to - c.p.start, left: tb.x, width: tb.w };
    },
    { equals: sameWin },
  );
  /** How many reads of the curve the window takes: one per pixel of the track. */
  const reads = () => Math.max(2, Math.ceil(win()?.width ?? 0));
  /** The value along the window, read once per pixel (value view). */
  const line = computed(() => {
    const w = win();
    return w && shownView() === 'value' ? sm().sample(w.from, w.to, reads()) : null;
  });
  /** The values the plot spans: from the reads above, the keyframes and handles in the window. */
  const range = computed<[number, number]>((): [number, number] => {
    const w = win();
    if (!w) return [0, 1];
    const z = valueZoom();
    if (z && z.key === `${cur()?.key}:${shownView()}`) return frozen() ?? z.r;
    return frozen() ?? yRange(stops(), shownView(), tokens(), [w.from, w.to], reads(), line() ?? undefined);
  });
  const pl = computed<PlotFrame | null>(() => {
    const w = win();
    return w ? plot({ left: w.left, width: w.width, from: w.from, to: w.to, top: TOP, bottom: BOTTOM(), range: range() }) : null;
  });
  /** The keyframes the window shows (and one past each side), each with its point and how it is drawn. */
  const points = computed<Point[]>(() => {
    const p = pl();
    const w = win();
    if (!p || !w) return [];
    const s = stops();
    const v = shownView();
    const c = sm();
    const [a, b] = shownStops(c, w.from, w.to);
    const out: Point[] = [];
    for (let i = a; i <= b; i++) {
      const x = p.x(s[i]!.t);
      const gap = Math.min(i > 0 ? x - p.x(s[i - 1]!.t) : Infinity, i + 1 < s.length ? p.x(s[i + 1]!.t) - x : Infinity);
      out.push({ i, x, y: v === 'value' ? p.y(Number(s[i]!.v)) : p.y(i === 0 ? 0 : c.progress(i, s[i]!.t)), look: lookAt(gap) });
    }
    return out;
  });
  /** The points a press can take: those drawn, and any picked or edited. */
  const pressable = () => {
    const on = new Set([...active(), ...ids()]);
    return points().filter((q) => q.look !== 'band' || on.has(q.i));
  };
  /** The handles of the curves being edited. */
  const handles = computed<HandleAt[]>(() => {
    const p = pl();
    if (!p) return [];
    const s = stops();
    const v = shownView();
    const out: HandleAt[] = [];
    for (const i of beziers()) {
      const f = segFrame(s, i, v, p);
      const b = bezOf(s[i]!.ease)!;
      if (!f) continue;
      const [x0, y0] = f.px(0, 0);
      const [x3, y3] = f.px(1, 1);
      if (quad()) {
        const [qx, qy] = f.px(...quadOf(b));
        out.push({ i, which: 'q', x: qx, y: qy, ax: x0, ay: y0 });
      } else {
        const [x1, y1] = f.px(b[0], b[1]);
        const [x2, y2] = f.px(b[2], b[3]);
        out.push({ i, which: '1', x: x1, y: y1, ax: x0, ay: y0 }, { i, which: '2', x: x2, y: y2, ax: x3, ay: y3 });
      }
    }
    return out;
  });
  /** Everything a press or a drag reads. */
  const geo = (): Geo | null => {
    const c = cur();
    const p = pl();
    const w = win();
    return c && p && w ? { c, s: stops(), v: shownView(), pl: p, from: w.from, to: w.to, range: range(), points: points(), handles: handles() } : null;
  };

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
      if (Math.abs(q.x - x) > d) continue;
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
    // the hand held (Space over the area, or its button): the drag moves the plot, from where it is now
    if (hand()) {
      drag = { kind: 'hand', view: src.view(), r: g.range };
      return panning.set(true);
    }
    playing.set(false);
    const hold = (h: HandleAt) => {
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
    const pt = nearest(pressable(), lx, ly, POINT_HIT);
    if (pt) {
      drag = null;
      picks.set({ key: g.c.key, ids: [pt.i] });
      src.seek(g.c.p.start + g.s[pt.i]!.t);
      return;
    }
    // the line from a keyframe to its handle takes the handle too, so one dragged out of sight can be taken back
    const line = onLine(g.handles, lx, ly);
    if (line) return hold(line);
    drag = { kind: 'box' };
    box.set({ x0: lx, y0: ly, x1: lx, y1: ly });
  };
  let gesture: ReturnType<typeof holdCurve> | undefined;
  const move = (e: GestureResponderEvent) => {
    const g = geo();
    if (!g || !drag) return;
    const p = inContent(e);
    const x = lx + p.pageX - x0,
      y = ly + p.pageY - y0;
    if (drag.kind === 'hand') return zoomTo(handDrag(x - lx, y - ly, zoomFrame(), drag.view, src.full(), drag.r));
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
    gesture ??= holdCurve(g.c, src.target(), sm, draft.set, () => frozen.set(null));
    gesture.move({ ts: [...into].map((i) => g.s[i]!.t), ease });
  };
  const release = () => {
    const c = cur();
    const was = drag;
    drag = null;
    cursor.set(PRECISE);
    panning.set(false);
    if (was?.kind === 'hand') return;
    if (was?.kind === 'box') {
      const b = box();
      box.set(null);
      // a press on empty space, not a box: nothing picked
      if (b && Math.hypot(b.x1 - b.x0, b.y1 - b.y0) < 3) picks.set({ key: c?.key ?? '', ids: [] });
      return;
    }
    if (!gesture) return frozen.set(null);
    // its keyframes may be at other times once their values are gone (timeline-rows.ts)
    if (c) void gesture.commit();
    else gesture.cancel();
    gesture = undefined;
  };
  const hover = (x: number, y: number) => {
    const g = geo();
    if (!g || drag) return;
    cursor.set(
      nearest(g.handles, x, y, HANDLE_HIT)
        ? dragCursor(false)
        : nearest(pressable(), x, y, POINT_HIT)
          ? POINTER
          : onLine(g.handles, x, y)
            ? dragCursor(false)
            : PRECISE,
    );
  };

  // ---- zoom and move (curve-zoom.ts): time is the play bar's window, so the plot stays lined up with the track
  const zoomFrame = (): ZoomFrame => ({ left: win()?.left ?? 0, width: win()?.width ?? 1, top: TOP, bottom: BOTTOM() });
  const zoomTo = (z: { time?: { from: number; to: number }; range?: Range } | null) => {
    if (!z) return;
    if (z.time) src.setView(z.time);
    if (z.range) valueZoom.set({ key: `${cur()?.key}:${shownView()}`, r: z.range });
  };
  const wheel = bind((e: WheelEvent) => zoomTo(plotWheel(e, e.position, zoomFrame(), src.view(), src.full(), range())));
  const pinch = bind((e: PinchEvent) => e.phase !== 'end' && zoomTo(plotPinch(e.delta, e.position, zoomFrame(), src.view(), src.full(), range())));
  const zoomed = () => !!valueZoom() || !isWhole(src.view(), src.full());
  const fit = () => {
    valueZoom.set(null);
    src.setView(src.full());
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
    for (const g of groups.values())
      chain = chain.then(() => (g.ts.length === 1 ? easeStop(c.x.name, g.ts[0]!, g.ease, src.target()) : easeStops(c.x.name, g.ts, g.ease, src.target())));
  };

  /** The points drawn as diamonds, a view each for tests and the guide's pointer: one per 12 points at most. */
  const marked = computed(() => points().filter((q) => q.look === 'diamond'));

  return (
    <View class="rounded-(--radius-lg) bg-surface-container-low" onStartShouldSetResponder={() => true} testID="curve-panel">
      {/* at its top edge, where there is room to grow: dragged up the plot is taller, down shorter */}
      <If when={src.grip}>
        <HeightGrip />
      </If>
      {/* one row of fixed height: nothing in it grows, wraps or comes and goes */}
      <View class="h-11 flex-row items-center gap-(--space-2) px-(--space-3)">
        <If when={src.title}>
          <Text class="shrink text-(length:--type-body-medium) leading-(--type-body-medium-line) text-foreground truncate">{src.title?.() ?? ''}</Text>
        </If>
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
        <ZoomTools zoomed={zoomed} onFit={fit} />
        <KeySmooth cur={cur} target={src.target} stops={stops} picked={ids} sampler={sm} ghost={ghost.set} onApplied={() => picks.set({ key: '', ids: [] })} />
        <CurvePresets name={() => cur()?.x.name ?? null} target={src.target} stops={stops} active={active} tokens={tokens} />
        <If when={src.close}>
          <IconButton icon="x" size="sm" label={src.close!.label} onPress={src.close!.run} testID={src.close!.testID} />
        </If>
      </View>
      <View
        style={{ height: src.height(), cursor: hand() ? dragCursor(panning()) : cursor() }}
        onLayout={(e) => width.set(e.bounds.size.width)}
        onStartShouldSetResponder={() => true}
        onResponderGrant={grant}
        onResponderMove={move}
        onResponderRelease={release}
        onResponderTerminate={() => {
          gesture?.cancel();
          gesture = undefined;
          release();
        }}
        onMouseMove={(e) => hover(e.position.x, e.position.y)}
        onMouseEnter={() => overCurve.set(true)}
        onMouseLeave={() => overCurve.set(false)}
        onWheel={wheel}
        onPinch={pinch}
        accessibilityLabel={tr('curve.area')}
        accessibilityValue={{ text: tr('preview.keys_count', { n: stops().length }) }}
        testID="curve-plot"
      >
        <Plot
          stops={stops}
          view={shownView}
          sampler={sm}
          win={win}
          pl={pl}
          line={line}
          range={range}
          unit={() => cur()?.x.unit ?? ''}
          points={points}
          handles={handles}
          ink={ink}
          active={active}
          picked={ids}
          ghost={ghost}
          width={width}
          bottom={BOTTOM}
        />
        <Overlay start={() => cur()?.p.start ?? 0} view={shownView} sampler={sm} pl={pl} win={win} box={box} />
        {/* where each diamond and each handle is, and the plot's empty top corner, for tests and the guide's pointer */}
        <View class="absolute h-px w-px" style={{ left: src.track().x + 4, top: 4, pointerEvents: 'none' }} testID="curve-plot-corner" />
        <Each of={marked()} key={(q) => q.i}>
          {(q) => <View class="absolute h-px w-px" style={{ left: q().x, top: q().y, pointerEvents: 'none' }} testID={`curve-point-${q().i}`} />}
        </Each>
        {handles().map((h) => (
          <View class="absolute h-px w-px" style={{ left: h.x, top: h.y, pointerEvents: 'none' }} testID={`curve-handle-${h.i}-${h.which}`} />
        ))}
        {handles().map((h) => (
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
  pl: PlotFrame;
  from: number;
  to: number;
  range: [number, number];
  points: Point[];
  handles: HandleAt[];
};

/** The plot itself, on a canvas: the seconds and the value's scale, the curve, the moves picked filled under, the
 * handles and each keyframe's point, all inside the window. Drawn again when any of those changes, never for the
 * playhead (Overlay). */
function Plot(props: {
  bottom: () => number;
  stops: () => CurveStop[];
  view: () => CurveView;
  sampler: () => ReturnType<typeof samplerOf>;
  win: () => Win | null;
  pl: () => PlotFrame | null;
  line: () => Float64Array | null;
  range: () => [number, number];
  unit: () => string;
  points: () => Point[];
  handles: () => HandleAt[];
  ink: () => string;
  active: () => number[];
  picked: () => number[];
  ghost: () => FitGhost | null;
  width: () => number;
}) {
  return (
    <Canvas
      class="absolute inset-0"
      style={{ pointerEvents: 'none' }}
      testID="curve-canvas"
      draw={(cx, size) => {
        cx.clearRect(0, 0, size.width, size.height);
        const pl = props.pl();
        const w = props.win();
        if (!pl || !w) return;
        const ink = props.ink();
        const faint = token('muted-foreground') as string;
        const muted = token('muted-foreground') as string;
        const s = props.stops();
        const v = props.view();
        const sm = props.sampler();
        const range = props.range();
        const xa = pl.x(w.from),
          xb = pl.x(w.to);
        const at = (t: number) => pl.x(t);
        const pxPerS = (xb - xa) / Math.max(1e-9, w.to - w.from);
        // seconds: a line each half second of the element's own clock (wider steps in a long window), stronger on whole ones
        const step = [0.5, 1, 2, 5, 10, 30, 60].find((d) => d * pxPerS >= 8) ?? 60;
        cx.lineWidth = 1;
        for (let t = Math.ceil(w.from / step) * step; t <= w.to + 1e-6; t += step) {
          cx.strokeStyle = faint;
          cx.globalAlpha = Math.abs(t - Math.round(t)) < 1e-6 ? 0.16 : 0.07;
          cx.beginPath();
          cx.moveTo(at(t), TOP - 8);
          cx.lineTo(at(t), props.bottom() + 6);
          cx.stroke();
        }
        // the value's scale, its labels in the room left of the track (inside it when there is none)
        const ticks = v === 'value' ? niceTicks(range[0], range[1]) : [0, 0.5, 1];
        const tstep = ticks.length > 1 ? ticks[1]! - ticks[0]! : 1;
        const places = Math.max(0, Math.ceil(-Math.log10(tstep) + 1e-9));
        const unit = props.unit();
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
        const line = (pts: [number, number][], lw: number, dash: number[] = []) => {
          if (pts.length < 2) return;
          cx.lineWidth = lw;
          cx.setLineDash(dash);
          cx.beginPath();
          cx.moveTo(pts[0]![0], pts[0]![1]);
          for (let k = 1; k < pts.length; k++) cx.lineTo(pts[k]![0], pts[k]![1]);
          cx.stroke();
          cx.setLineDash([]);
        };
        /** A stretch (seconds) cut to the window, read every `px` points along it. */
        const sample = (a: number, b: number, y: (t: number) => number, px = 1.5) => {
          const out: [number, number][] = [];
          const x0 = Math.max(xa, at(a)),
            x1 = Math.min(xb, at(b));
          for (let x = x0; x <= x1 + 0.01; x += px) out.push([Math.min(x, x1), y(pl.t(Math.min(x, x1)))]);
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
        const shownActive = [...active].filter((i) => s[i]!.t >= w.from && s[i - 1]!.t <= w.to);
        if (v === 'value') {
          const y = (t: number) => pl.y(sm.numberAt(t));
          for (const i of shownActive) fill(sample(s[i - 1]!.t, s[i]!.t, y), props.bottom(), 0.1);
          // held before the first keyframe
          if (at(s[0]!.t) > xa)
            line(
              [
                [xa, pl.y(Number(s[0]!.v))],
                [Math.min(xb, at(s[0]!.t)), pl.y(Number(s[0]!.v))],
              ],
              1.6,
              [3, 4],
            );
          // the curve: the value read once per pixel across the window, from the first keyframe on
          const reads = props.line();
          if (reads) {
            const n = reads.length - 1;
            const pts: [number, number][] = [];
            const x0 = at(s[0]!.t);
            for (let j = 0; j <= n; j++) {
              const x = xa + ((xb - xa) * j) / n;
              if (x < x0) continue;
              if (!pts.length && x > x0 && x0 >= xa) pts.push([x0, pl.y(Number(s[0]!.v))]);
              pts.push([x, pl.y(reads[j]!)]);
            }
            line(pts, 2);
          }
          for (const i of shownActive) line(sample(s[i - 1]!.t, s[i]!.t, y), 3.6);
          drawGhost(cx, props.ghost(), pl, xa, xb, ink);
        } else {
          // each move's progress, 0 to 1; moves under 3 points wide are too dense to draw one by one: a band shows where
          // they are
          let band: [number, number] | null = null;
          const flush = () => {
            if (!band) return;
            cx.globalAlpha = 0.14;
            cx.fillRect(band[0], pl.y(1), Math.max(1, band[1] - band[0]), pl.y(0) - pl.y(1));
            cx.globalAlpha = 1;
            band = null;
          };
          const [a0, b0] = shownStops(sm, w.from, w.to);
          for (let i = Math.max(1, a0); i <= b0; i++) {
            const a = s[i - 1]!.t,
              b = s[i]!.t;
            const wide = at(b) - at(a);
            if (wide < 3 && !active.has(i)) {
              const x0 = Math.max(xa, at(a)),
                x1 = Math.min(xb, at(b));
              band = band && x0 - band[1] < 1 ? [band[0], x1] : (flush(), [x0, x1]);
              continue;
            }
            flush();
            const p = (t: number) => sm.progress(i, t);
            if (wide >= 12) {
              // its speed, filled under: how fast the move goes at each moment, scaled to the move's own peak
              const h = (b - a) / 400;
              const speed = sample(a, b, (t) => Math.abs(p(Math.min(b, t + h)) - p(Math.max(a, t - h))));
              const peak = Math.max(1e-9, ...speed.map(([, q]) => q));
              fill(
                speed.map(([x, q]) => [x, pl.y((q / peak) * 0.9)]),
                pl.y(0),
                active.has(i) ? 0.22 : 0.1,
              );
            }
            line(
              sample(a, b, (t) => pl.y(p(t))),
              active.has(i) ? 3.6 : 2,
            );
          }
          flush();
        }
        // the handles of the curves being edited
        for (const h of props.handles()) {
          cx.globalAlpha = 1;
          if (h.which === 'q') {
            const f = segFrame(s, h.i, v, pl)!;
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
        // each keyframe's point: a diamond with room for one, filled when picked or edited; a dot where they are close;
        // none where they are closer still (the curve shows them)
        const picked = new Set(props.picked());
        for (const q of props.points()) {
          const on = active.has(q.i) || picked.has(q.i);
          if (q.look === 'band' && !on) continue;
          if (q.look === 'tick' && !on) {
            cx.fillStyle = ink;
            cx.beginPath();
            cx.arc(q.x, q.y, 1.8, 0, Math.PI * 2);
            cx.fill();
            continue;
          }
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
        props.width();
      }}
    />
  );
}
