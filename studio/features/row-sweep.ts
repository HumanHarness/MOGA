// A finger swept down a list to preview its rows, one after another, without picking any (the tab column's element
// list, tab-elements.tsx): what a mouse does by passing over the rows, a finger does by holding one and sliding.
//   - A tap (down and up before HOLD_MS) is the row's own press: it picks.
//   - A flick (the finger moves past SLOP before HOLD_MS) is the scroll view's: it scrolls, and nothing is previewed.
//   - A hold (still, within SLOP, for HOLD_MS) starts the sweep: the row under the finger is lit and previewed, and the
//     list claims the touch from then on (the scroll view no longer takes it), so sliding up and down moves the preview
//     to the row under the finger. Near the list's top or bottom edge it scrolls, faster the nearer the edge, so a long
//     list is swept whole. Lifting the finger ends it with nothing picked; the row's press that the lift would make is
//     swallowed.
// The mouse never sweeps: it previews by hovering (peek.ts).
import { signal, untracked, type GestureResponderEvent, type ScrollEvent, type ScrollRef } from 'nsh';

/** How long a finger rests on a row before the sweep starts, and how far it may move meanwhile (points) before the
 * touch counts as a scroll instead. A system long press waits 500 ms; a sweep is the list's main touch gesture, so
 * it starts sooner, still well past a tap (about 100 ms). */
export const HOLD_MS = 300;
export const SLOP = 8;
/** The band at each end of the list that scrolls it while swept (points), and the speed at its outer edge (points a
 * second); at the band's inner edge the speed is 0. */
const EDGE = 48;
const MAX_SPEED = 900;
const TICK_MS = 16;
/** A row's press this soon after a sweep ends is the lift that ended it. */
const SWALLOW_MS = 400;

type Span = { y: number; h: number };

/**
 * The sweep of one list. `ids` are its rows in order; `onPeek` hears the row swept to (null when the sweep ends).
 * Spread `scroll` on the Scroll, `rows` on the view holding the rows inside it, and `row(id)` on each row; read
 * `swept()` to light a row, and ask `swallow()` in a row's press (true: the press ends a sweep and picks nothing).
 */
export function rowSweep(o: { ids: () => string[]; onPeek: (id: string | null) => void }) {
  const swept = signal<string | null>(null);
  const spans = new Map<string, Span>();
  let scroller: ScrollRef | undefined;
  let offset = 0;
  let viewH = 0;
  let contentH = 0;
  /** The list's viewport on the page, measured when a sweep starts (it does not move during one). */
  let view: { top: number; h: number } | null = null;
  let down: { x: number; y: number } | null = null;
  let finger = 0;
  let hold: ReturnType<typeof setTimeout> | undefined;
  let tick: ReturnType<typeof setInterval> | undefined;
  let sweeping = false;
  /** When the last sweep ended: the row's press its lift makes comes just after, and is swallowed. */
  let endedAt = 0;

  /** The row at a point on the page, by the rows' places in the content and how far it is scrolled. */
  const rowAt = (pageY: number) => {
    if (!view) return null;
    const y = pageY - view.top + offset;
    for (const id of o.ids()) {
      const s = spans.get(id);
      if (s && y >= s.y && y < s.y + s.h) return id;
    }
    return null;
  };
  const follow = () => {
    const id = rowAt(finger);
    if (!id || id === untracked(swept)) return;
    swept.set(id);
    o.onPeek(id);
  };
  const stop = () => {
    clearTimeout(hold);
    clearInterval(tick);
    hold = tick = undefined;
    down = null;
    if (!sweeping) return;
    sweeping = false;
    endedAt = Date.now();
    swept.set(null);
    o.onPeek(null);
  };
  // near an edge the list scrolls under the finger, and the row under it changes with it
  const edgeScroll = () => {
    if (!view || !scroller) return;
    const fromTop = finger - view.top;
    const fromBottom = view.top + view.h - finger;
    const k = fromTop < EDGE ? -(1 - Math.max(0, fromTop) / EDGE) : fromBottom < EDGE ? 1 - Math.max(0, fromBottom) / EDGE : 0;
    if (!k) return;
    const max = Math.max(0, contentH - viewH);
    const next = Math.max(0, Math.min(max, offset + (k * MAX_SPEED * TICK_MS) / 1000));
    if (next === offset) return;
    offset = next;
    scroller.scrollTo({ y: next, animated: false });
    follow();
  };
  const start = async () => {
    hold = undefined;
    const m = await scroller?.measure().catch(() => null);
    if (!down || !m) return;
    view = { top: m.pagePosition.y, h: m.bounds.size.height };
    sweeping = true;
    follow();
    tick = setInterval(edgeScroll, TICK_MS);
  };

  return {
    swept,
    swallow: () => sweeping || Date.now() - endedAt < SWALLOW_MS,
    scroll: {
      ref: (r: ScrollRef) => (scroller = r),
      scrollEventThrottle: TICK_MS,
      onScroll: (e: ScrollEvent) => {
        offset = e.offset.y;
        viewH = e.size.height;
        contentH = e.contentSize.height;
      },
      onLayout: (e: { bounds: { size: { height: number } } }) => (viewH = e.bounds.size.height),
    },
    rows: {
      onLayout: (e: { bounds: { size: { height: number } } }) => (contentH = e.bounds.size.height),
      // watched, not claimed: a tap stays the row's press and a flick the scroll view's
      onTouchStart: (e: GestureResponderEvent) => {
        stop();
        if (e.pointerType === 'mouse' || e.touches.length > 1) return;
        down = { x: e.pageX, y: e.pageY };
        finger = e.pageY;
        hold = setTimeout(() => void start(), HOLD_MS);
      },
      onTouchMove: (e: GestureResponderEvent) => {
        finger = e.pageY;
        if (sweeping) return follow();
        if (down && Math.hypot(e.pageX - down.x, e.pageY - down.y) > SLOP) stop();
      },
      onTouchEnd: stop,
      onTouchCancel: stop,
      // once sweeping, the list takes the finger: the scroll view and the row's press let go of it
      onMoveShouldSetResponderCapture: () => sweeping,
      onStartShouldSetResponderCapture: () => sweeping,
      onResponderGrant: () => true,
      onResponderTerminationRequest: () => !sweeping,
      onResponderMove: (e: GestureResponderEvent) => {
        finger = e.pageY;
        follow();
      },
      onResponderRelease: stop,
      onResponderTerminate: stop,
    },
    row: (id: string) => ({
      onLayout: (e: { bounds: { origin: { y: number }; size: { height: number } } }) => spans.set(id, { y: e.bounds.origin.y, h: e.bounds.size.height }),
    }),
  };
}
