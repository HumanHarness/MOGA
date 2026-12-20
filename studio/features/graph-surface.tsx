// The area a graph view draws on (graph-view.tsx): scrolled by a drag on its background or the wheel, zoomed by Ctrl/⌘ +
// the wheel, and the one gesture a hand makes on it at a time (graph-gesture.ts's table), with what it moved in the
// content's own points and the view scrolling on when a held drag comes near an edge.
import { cleanup, keymap, signal, View, type GestureResponderEvent, type JSX, type PressEvent, type ViewRef, type WheelEvent } from 'nsh';
import { scoped } from '../scope';
import { dragCursor } from '../ui/cursors';
import { inContent } from '../ui/zoom';
import { dragSession, edgePan, gestures, type Gesture } from './graph-gesture';

export const ZOOM_MIN = 0.25;
export const ZOOM_MAX = 2;

export type XY = { x: number; y: number };

/** Where each view was moved to and how far it is zoomed, by what it shows (a layer's id, or the composition's): kept
 * while the app is open. */
const pans = scoped<Record<string, XY>>({});
const zooms = scoped<Record<string, number>>({});
export const COMP = '';

/** The gesture under the hand, one at a time, moving only as graph-gesture.ts's table says. */
export const gestureNow = scoped<Gesture>('idle');
const GESTURES = gestures((m) => console.warn(m));
function gestureTo(g: Gesture) {
  GESTURES.move(gestureNow(), g);
  gestureNow.set(g);
}

/** One view's scroll and zoom, and its size on screen (for scrolling on at its edges). */
export type ViewCtl = {
  view: () => string;
  size: () => { width: number; height: number };
  setSize: (s: { width: number; height: number }) => void;
  pan: () => XY;
  setPan: (p: XY) => void;
  zoom: () => number;
  setZoom: (z: number) => void;
};
export function viewCtl(view: () => string): ViewCtl {
  const size = signal({ width: 0, height: 0 });
  const pan = () => pans()[view()] ?? { x: 0, y: 0 };
  const setPan = (p: XY) => pans.set({ ...pans(), [view()]: { x: Math.max(0, Math.round(p.x)), y: Math.max(0, Math.round(p.y)) } });
  const zoom = () => zooms()[view()] ?? 1;
  return {
    view,
    size,
    setSize: (s) => size.set(s),
    pan,
    setPan,
    zoom,
    setZoom: (z) => {
      const z0 = zoom();
      const z1 = Math.round(Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, z)) * 100) / 100;
      if (z1 === z0) return;
      const p = pan();
      zooms.set({ ...zooms(), [view()]: z1 });
      setPan({ x: (p.x * z1) / z0, y: (p.y * z1) / z0 });
    },
  };
}

/** A hand held on something of the view: `move` hears how far it went, in the content's points (with what the view
 * scrolled on at an edge), `end` whether it moved before it was let go, `cancel` a hand taken away (written nothing).
 * `near` is where in the content the hand started, for the edges. Starts only while no other gesture is under way. */
export function drag(
  ctl: ViewCtl,
  kind: Gesture,
  h: { start?: (e: GestureResponderEvent) => void; near: () => XY; move: (d: XY) => void; end: (moved: boolean) => void; cancel?: () => void },
) {
  let p0: XY = { x: 0, y: 0 };
  let last: XY = { x: 0, y: 0 };
  let pan0: XY = { x: 0, y: 0 };
  let moved = false;
  let handle: ViewRef | undefined;
  const delta = () => ({ x: (last.x - p0.x + ctl.pan().x - pan0.x) / ctl.zoom(), y: (last.y - p0.y + ctl.pan().y - pan0.y) / ctl.zoom() });
  const session = dragSession(
    (cancel) => (kind === 'moving' ? keymap.bind('escape', cancel, { when: 'always', overFocused: true }) : () => {}),
    (cancelled) => {
      gestureTo('idle');
      if (!cancelled) return h.end(moved);
      moved = true;
      if (kind === 'moving') ctl.setPan(pan0);
      if (h.cancel) h.cancel();
      else h.end(false);
    },
  );
  cleanup(session.cancel);
  return {
    moved: () => moved,
    props: {
      ...(kind === 'moving' ? { focusable: true, ref: (r: ViewRef) => (handle = r), onBlur: session.cancel } : {}),
      onStartShouldSetResponder: () => gestureNow() === 'idle',
      onResponderGrant: (e: GestureResponderEvent) => {
        if (session.active()) return;
        const p = inContent(e);
        p0 = last = { x: p.pageX, y: p.pageY };
        pan0 = ctl.pan();
        moved = false;
        session.start();
        gestureTo(kind);
        h.start?.(e);
      },
      onResponderMove: (e: GestureResponderEvent) => {
        if (!session.active()) return;
        const p = inContent(e);
        last = { x: p.pageX, y: p.pageY };
        if (!moved && Math.abs(last.x - p0.x) + Math.abs(last.y - p0.y) < 4) return;
        if (!moved) handle?.focus();
        if (!session.active()) return;
        moved = true;
        gestureTo(kind);
        h.move(delta());
        if (kind === 'panning') return;
        // near an edge, the view scrolls on under a held box, wire or frame
        const z = ctl.zoom();
        const n = h.near();
        const d = delta();
        const local = { x: (n.x + d.x) * z - ctl.pan().x, y: (n.y + d.y) * z - ctl.pan().y };
        const by = edgePan(local, ctl.size());
        if (by.x || by.y) {
          ctl.setPan({ x: ctl.pan().x + by.x, y: ctl.pan().y + by.y });
          h.move(delta());
        }
      },
      onResponderRelease: session.release,
      onResponderTerminate: session.cancel,
    },
  };
}

/** The cut tool's stroke while it is drawn, in the content's points. */
export const cutLine = scoped<XY[] | null>(null);

/** The area the boxes sit on: scrolled by the wheel or a drag on its background (with `select`, only while the hand is
 * held; else that drag draws a box that picks), zoomed by Ctrl/⌘ + the wheel; with
 * the cut tool (`cut.on`), a drag on the background draws a stroke instead, handed to `cut.done` as it is let go.
 * `onPress` gets the point pressed in the content's own points, when the press was on the background. */
export function Surface(props: {
  ctl: ViewCtl;
  width: number;
  height: number;
  onPress: (at: XY) => void;
  /** A right click on the background, at the content's point (the node search). */
  menu?: (at: XY) => void;
  cut?: { on: () => boolean; done: (stroke: XY[]) => void };
  /** A drag on the background draws a box from where it went down (`from`, with the keys held) to the hand (`to`), let
   * go with `done`; `hand` says when it pans instead (Space held, the hand tool). Without it, the drag pans. */
  select?: {
    hand: () => boolean;
    from: (at: XY, keys: { shift?: boolean; platform?: boolean; control?: boolean }) => void;
    to: (at: XY) => void;
    done: (moved: boolean) => void;
  };
  children?: JSX.Element;
}) {
  const ctl = props.ctl;
  let from = { x: 0, y: 0 };
  const pan = drag(ctl, 'panning', {
    start: () => (from = ctl.pan()),
    near: () => ({ x: 0, y: 0 }),
    move: (d) => ctl.setPan({ x: from.x - d.x * ctl.zoom(), y: from.y - d.y * ctl.zoom() }),
    end: () => {},
  });
  let p0: XY = { x: 0, y: 0 };
  let stroke: XY[] = [];
  const cutter = drag(ctl, 'cutting', {
    start: (e) => {
      p0 = { x: (e.locationX + ctl.pan().x) / ctl.zoom(), y: (e.locationY + ctl.pan().y) / ctl.zoom() };
      stroke = [p0];
      cutLine.set(stroke);
    },
    near: () => stroke[stroke.length - 1] ?? p0,
    move: (d) => {
      stroke = [...stroke, { x: p0.x + d.x, y: p0.y + d.y }];
      cutLine.set(stroke);
    },
    end: (moved) => {
      cutLine.set(null);
      if (moved && stroke.length > 1) props.cut?.done(stroke);
    },
    cancel: () => cutLine.set(null),
  });
  let s0: XY = { x: 0, y: 0 };
  const picker = drag(ctl, 'selecting', {
    start: (e) => {
      s0 = { x: (e.locationX + ctl.pan().x) / ctl.zoom(), y: (e.locationY + ctl.pan().y) / ctl.zoom() };
      props.select?.from(s0, e.modifiers ?? {});
    },
    near: () => s0,
    move: (d) => props.select?.to({ x: s0.x + d.x, y: s0.y + d.y }),
    end: (moved) => props.select?.done(moved),
    cancel: () => props.select?.done(false),
  });
  /** The background's hand: the cut tool's stroke, a box that picks, or a pan, chosen as the hand goes down. */
  let hand = pan;
  const cutting = () => props.cut?.on() ?? false;
  const panning = () => !props.select || props.select.hand();
  return (
    <View
      class="flex-1 overflow-hidden"
      style={{ cursor: cutting() ? 'crosshair' : panning() ? dragCursor(gestureNow() === 'panning') : 'default' }}
      // a hidden graph (the properties panel on its rows, display: none) lays out at 0×0, which nearView reads as
      // everything in view: it keeps the last real size, so a hidden graph makes no more boxes than it showed
      onLayout={(e) => e.bounds.size.width > 0 && e.bounds.size.height > 0 && ctl.setSize({ width: e.bounds.size.width, height: e.bounds.size.height })}
      onWheel={(e: WheelEvent) => {
        const k = e.deltaMode === 'lines' ? 24 : 1;
        if (e.modifiers.control || e.modifiers.platform) ctl.setZoom(ctl.zoom() * Math.exp(-(e.delta.y || e.delta.x) * k * 0.01));
        else ctl.setPan({ x: ctl.pan().x + e.delta.x * k, y: ctl.pan().y + e.delta.y * k });
      }}
      onStartShouldSetResponder={() => gestureNow() === 'idle'}
      onResponderGrant={(e: GestureResponderEvent) => {
        hand = cutting() ? cutter : panning() ? pan : picker;
        hand.props.onResponderGrant(e);
      }}
      onResponderMove={(e: GestureResponderEvent) => hand.props.onResponderMove(e)}
      onResponderRelease={() => hand.props.onResponderRelease()}
      onResponderTerminate={() => hand.props.onResponderTerminate()}
      onContextMenu={props.menu && ((e) => props.menu!({ x: (e.position.x + ctl.pan().x) / ctl.zoom(), y: (e.position.y + ctl.pan().y) / ctl.zoom() }))}
      onPress={(e: PressEvent) => {
        if (!hand.moved()) props.onPress({ x: (e.position.x + ctl.pan().x) / ctl.zoom(), y: (e.position.y + ctl.pan().y) / ctl.zoom() });
      }}
      testID={`graph-surface${ctl.view() ? `-${ctl.view()}` : ''}${cutting() ? '-cutting' : panning() && props.select ? '-hand' : ''}`}
    >
      <View
        class="absolute"
        style={{
          left: -ctl.pan().x,
          top: -ctl.pan().y,
          width: props.width,
          height: props.height,
          ...(ctl.zoom() === 1 ? {} : { scale: ctl.zoom(), transformOrigin: 'top left' }),
        }}
        testID="graph-content"
      >
        {props.children}
      </View>
    </View>
  );
}

/** The control points of a wire: out to the right of its start, in from the left of its end. */
export function controls(c: { a: { x: number; y: number }; b: { x: number; y: number } }) {
  const dx = Math.max(40, Math.abs(c.b.x - c.a.x) / 2);
  return [c.a, { x: c.a.x + dx, y: c.a.y }, { x: c.b.x - dx, y: c.b.y }, c.b] as const;
}

/** Why a write of the graph view was not sent (a wire written in the file), said where a write the file refused is, until
 * the next press. */
export const graphSaid = scoped<string | null>(null);
