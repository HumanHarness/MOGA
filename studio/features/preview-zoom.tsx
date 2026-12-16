// The preview's zoom in the Studio: the view kept per thing shown, the gestures that change it and the chip over a
// zoomed-in frame. The rules (framing, zoom about the pointer, which wheel does what) are in preview-view.ts.
import {
  computed,
  Image,
  pixelRatio,
  signal,
  Text,
  untracked,
  View,
  type GestureResponderEvent,
  type KeyEvent,
  type JSX,
  type MouseEvent,
  type PinchEvent,
  type WheelEvent,
} from 'nsh';
import { ARROW, dragCursor } from '../ui/cursors';
import { inContent, uiZoom } from '../ui/zoom';
import { layoutDragging } from '../ui/collapse';
import { t as tr } from 'nsh/i18n';
import { IconButton } from '../ui/button';
import { asset, composition, playhead, playing, reference, timeline } from '../store';
import { heavyAt } from './frame-owed';
import { shownFit, type PreviewFit } from './preview-quality';
import { underlay } from './zoom-underlay';
import { viewable } from '../api';
import { bind, here, scoped } from '../scope';
import { pressing } from '../background';
import { stageFrame } from './preview-stage';
import { frame, isZoomed, MAX_ZOOM, panBy, previewWheel, stepZoom, WHOLE, zoomAt, zoomText, type Size, type View as ZoomView } from './preview-view.ts';

/** What the frame hands to the zoom: a wheel (true when taken, before time takes it), a pinch, the mouse moving (true
 * when its middle button is held: a drag that moves the picture), and a drag with the hand (`hand`: by how far the
 * pointer moved since the last step, window points); positions in the frame's own points. */
export type FrameZoom = {
  wheel: (e: WheelEvent) => boolean;
  pinch: (e: PinchEvent) => void;
  middle: (e: MouseEvent) => boolean;
  hand: (dx: number, dy: number) => void;
};

/** How long a pinch, wheel or pan rests before the stage draws the frame at its new size, ms. */
const ZOOM_REST_MS = 160;
const wholeFrame = {};

/** The view and what it was for: anything else shown starts whole. */
const kept = scoped<{ of: string; view: ZoomView }>({ of: '', view: WHOLE });
const shownNow = () => `${composition()}|${asset()}|${reference()}`;

/** The pointer is over the preview's body: Space there, zoomed in, takes the hand instead of playing (shortcuts.ts). */
export const overPreview = signal(false);
/** The pointer moved over the frame a moment ago (`STILL_MS`): while it plays, the chip shows only then, so a zoomed-in
 * film plays with nothing over its corner. */
const stirred = signal(false);
const STILL_MS = 1500;
let stillTimer: ReturnType<typeof setTimeout> | undefined;
function stir() {
  stirred.set(true);
  clearTimeout(stillTimer);
  stillTimer = setTimeout(() => stirred.set(false), STILL_MS);
}
/** The hand is held: a drag on the frame moves the picture instead of picking or drawing a box. */
export const previewHand = signal(false);
/** Whether the hand moved the picture since it was taken: a tap of Space that moved nothing still plays when let go. */
let handMoved = false;
/**
 * Space over a zoomed-in preview, as in Figma and the curve area: held, the hand moves the picture with a drag; a tap
 * that moved nothing plays or pauses when it is let go (`spaceUp`). False when the pointer is elsewhere or the frame is
 * whole, and Space plays at once. A second press puts down a hand whose release was not heard (the focus moved away).
 */
export function spaceOverPreview(): boolean {
  if (previewHand()) {
    previewHand.set(false);
    return true;
  }
  if (!overPreview() || kept().of !== shownNow() || !isZoomed(kept().view)) return false;
  handMoved = false;
  previewHand.set(true);
  return true;
}
/** Space let go over the preview: the hand is put down, and a tap that moved nothing plays or pauses. */
export function spaceUp() {
  if (!previewHand()) return;
  previewHand.set(false);
  if (!handMoved) playing.set(!playing());
}

/**
 * The preview's zoom over a body of `room` points: where the frame's box and the frame are (`shown`), and the handlers
 * for the frame and for the body around it. `off` says when there is nothing to zoom (nothing shown, or compare mode's
 * two frames).
 */
export function previewZoom(room: () => Size, off: () => boolean) {
  const film = () => ({
    width: timeline()?.width ?? 16,
    height: timeline()?.height ?? 9,
  });
  const view = () => (kept().of === shownNow() ? kept().view : WHOLE);
  const shown = computed(() => frame(room(), film(), view()));
  const zoomed = () => !off() && isZoomed(shown().view);
  // a pinch, a wheel or a pan moves the picture the stage last drew (`held`), scaled and moved as it goes; only once the
  // hand rests (ZOOM_REST_MS, fingers off) is the stage told, and draws the frame sharp at the new size once. Told at
  // each step, a page drew its whole frame again for each (blurs and all), which in WebKit holds the UI's thread: a
  // pinch on an iPad went in jolts, as a scrub did
  const held = signal<(ReturnType<typeof frame> & { camera: ZoomView }) | null>(null);
  const w = here();
  let rest: ReturnType<typeof setTimeout> | undefined;
  const settle = () =>
    w.run(() => {
      if (pressing()) return void (rest = setTimeout(settle, ZOOM_REST_MS));
      held.set(null);
    });
  stageFrame.set(
    computed(() => {
      const camera = held()?.camera ?? view();
      if (camera.zoom === 1) return wholeFrame;
      const { width, height } = film();
      return { camera: { ...camera, aspect: width > 0 && height > 0 ? width / height : 16 / 9 } };
    }),
  );
  // the share of the film's pixels the screen shows it at, fitted whole: the size its seconds bake at (preview-quality.ts)
  const fit = computed<PreviewFit | null>((last: PreviewFit | null | undefined) => {
    if (layoutDragging() && last != null) return last;
    const r = room();
    if (r.width <= 0 || r.height <= 0 || !timeline()?.width) return null;
    const dpr = pixelRatio();
    return { share: (frame(r, film(), WHOLE).image.width * uiZoom() * dpr) / film().width, dpr };
  });
  shownFit.set(fit);
  const set = (v: ZoomView) => {
    clearTimeout(rest);
    held.set(null);
    kept.set({ of: shownNow(), view: v });
  };
  const glide = (v: ZoomView) => {
    // a frame light to draw is drawn sharp at each step; only a heavy one, where it would hold the UI, is held
    if (!held() && !w.run(() => heavyAt(untracked(playhead)))) return set(v);
    if (!held()) held.set({ ...shown(), camera: view() });
    kept.set({ of: shownNow(), view: v });
    clearTimeout(rest);
    rest = setTimeout(settle, ZOOM_REST_MS);
  };
  /** The stage's box while the picture is held: the size it was drawn at, moved and scaled to where the frame is now. */
  const gliding = computed(() => {
    const h = held();
    if (!h || !h.image.width) return null;
    const m = shown();
    const k = m.image.width / h.image.width;
    return { width: h.mask.width, height: h.mask.height, x: m.image.x - h.image.x * k, y: m.image.y - h.image.y * k, k };
  });
  // a point of the frame (its own points, at this zoom) in the body's
  const inRoom = (p: { x: number; y: number }) => ({
    x: shown().mask.left + shown().image.x + p.x,
    y: shown().mask.top + shown().image.y + p.y,
  });
  const zoomBy = (k: number, at?: { x: number; y: number }) => glide(zoomAt(room(), film(), shown().view, shown().view.zoom * k, at));
  const moveBy = (dx: number, dy: number) => glide(panBy(room(), film(), shown().view, dx, dy));
  /** A wheel the zoom takes (true): over the frame about the pointer (`at`, the body's points), around it about the middle. */
  const wheel = (e: WheelEvent, at?: { x: number; y: number }) => {
    if (off()) return false;
    const m = previewWheel(e, zoomed());
    if (!m) return false;
    stir();
    if ('zoom' in m) zoomBy(m.zoom, at);
    else moveBy(m.pan.x, m.pan.y);
    return true;
  };
  // where a middle-button drag was a moment ago, in the window's points
  let from: { x: number; y: number } | null = null;
  const onFrame: FrameZoom = {
    wheel: (e) => wheel(e, inRoom(e.position)),
    pinch: (e) => {
      if (off()) return;
      stir();
      zoomBy(1 + e.delta, inRoom(e.position));
    },
    middle: (e) => {
      stir();
      if (e.pressedButton !== 'middle') {
        from = null;
        return false;
      }
      if (from && zoomed()) moveBy(e.pagePosition.x - from.x, e.pagePosition.y - from.y);
      from = e.pagePosition;
      return true;
    },
    hand: (dx, dy) => {
      handMoved = true;
      moveBy(dx, dy);
    },
  };
  return {
    shown,
    zoomed,
    gliding,
    /** The chip over the corner: zoomed in, with the pointer over the preview, and while it plays only just after the
     * pointer moved. */
    chip: () => zoomed() && !layoutDragging() && overPreview() && (!playing() || stirred()),
    onFrame,
    step: (dir: 1 | -1) => set(zoomAt(room(), film(), shown().view, stepZoom(shown().view.zoom, dir))),
    whole: () => set(WHOLE),
    /** The body's handlers around the frame: a wheel the zoom does not take goes to `scrub`; a pinch zooms; the pointer
     * over it and Space let go there drive the hand. */
    body: (scrub: (e: WheelEvent) => void) => ({
      onWheel: bind((e: WheelEvent) => wheel(e) || scrub(e)),
      onPinch: bind((e: PinchEvent) => !off() && zoomBy(1 + e.delta)),
      onMouseEnter: () => overPreview.set(true),
      onMouseLeave: () => overPreview.set(false),
      onKeyUp: (e: KeyEvent) => e.key === ' ' && spaceUp(),
    }),
  };
}

/** The frame's box: the whole frame at 1×; zoomed in, the frame cut to the body, the part shown where the view is, and
 * the chip over its corner while the pointer is there (`chip`). The children are the frame's own (the stage and what is drawn over it), at the zoomed size. */
export function ZoomedFrame(props: { zoom: ReturnType<typeof previewZoom>; stage?: JSX.Element; children?: JSX.Element }) {
  const f = () => props.zoom.shown();
  return (
    <View
      class="overflow-hidden"
      style={{ width: f().mask.width, height: f().mask.height, cursor: ARROW }}
      onStartShouldSetResponder={() => true}
      testID="stage-mask"
    >
      {/* while a zoom or pan holds the stage, the whole frame's picture under it: what the held stage never drew shows
      that instead of nothing (zoom-underlay.ts) */}
      <If when={props.zoom.gliding() && underlay()?.t === playhead()}>
        <Image
          src={viewable(underlay()?.url ?? '')}
          style={{ position: 'absolute', left: f().image.x, top: f().image.y, width: f().image.width, height: f().image.height }}
          testID="stage-underlay"
        />
      </If>
      {/* the stage's web view is the part that shows, not the whole zoomed frame: the stage page moves and zooms the frame
      in it (sendView) */}
      {props.stage}
      <View
        class="absolute"
        style={{
          left: f().image.x,
          top: f().image.y,
          width: f().image.width,
          height: f().image.height,
        }}
        testID="stage-zoomed"
      >
        {props.children}
      </View>
      {/* with the hand held (Space, zoomed in) a drag anywhere on the frame moves the picture, and picks nothing */}
      <If when={previewHand()}>
        <HandLayer move={props.zoom.onFrame.hand} />
      </If>
      <If when={props.zoom.chip()}>
        <ZoomChip zoom={f().view.zoom} step={props.zoom.step} whole={props.zoom.whole} />
      </If>
    </View>
  );
}

/** Over the frame while the hand is held: an open hand, closed while it drags the picture. */
function HandLayer(props: { move: (dx: number, dy: number) => void }) {
  const held = signal(false);
  let at = { x: 0, y: 0 };
  const page = (e: GestureResponderEvent) => {
    const p = inContent(e);
    return { x: p.pageX, y: p.pageY };
  };
  return (
    <View
      class="absolute inset-0"
      style={{ cursor: dragCursor(held()) }}
      onStartShouldSetResponder={() => true}
      onResponderGrant={(e: GestureResponderEvent) => {
        at = page(e);
        held.set(true);
      }}
      onResponderMove={(e: GestureResponderEvent) => {
        const p = page(e);
        props.move(p.x - at.x, p.y - at.y);
        at = p;
      }}
      onResponderRelease={() => held.set(false)}
      onResponderTerminate={() => held.set(false)}
      testID="preview-hand"
    />
  );
}

/** Over a zoomed-in frame's bottom right corner: how far in, a step either way, and back to the whole frame. */
export function ZoomChip(props: { zoom: number; step: (dir: 1 | -1) => void; whole: () => void }) {
  return (
    <View
      class="absolute bottom-(--space-2) right-(--space-2) flex-row items-center gap-(--space-1) rounded-(--radius-full) bg-surface-container-high p-(--space-1) shadow-md"
      onMouseMove={stir}
      testID="zoom-chip"
    >
      <IconButton icon="zoom-out" label={tr('preview.zoom_out')} size="sm" onPress={() => props.step(-1)} testID="zoom-out" />
      <Text class="min-w-10 text-center text-(length:--type-label-medium) leading-(--type-label-medium-line) text-foreground" testID="zoom-level">
        {zoomText(props.zoom)}
      </Text>
      <IconButton icon="zoom-in" label={tr('preview.zoom_in')} size="sm" disabled={props.zoom >= MAX_ZOOM} onPress={() => props.step(1)} testID="zoom-in" />
      <IconButton icon="scan" label={tr('preview.zoom_fit')} size="sm" onPress={props.whole} testID="zoom-fit" />
    </View>
  );
}
