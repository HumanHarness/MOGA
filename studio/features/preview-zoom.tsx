import { previewFormat } from './preview-format';
// The preview's canvas in the Studio: the view kept per thing shown, the gestures that zoom and move it and the chip
// over it. The rules (framing, zoom about the pointer, which wheel does what) are in preview-view.ts.
import {
  Canvas,
  token,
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
import { Button, Hint, IconButton } from '../ui/button';
import { Popover } from 'nsh/base';
import { shownComposition, playhead, playing, reference } from '../store';
import { heavyAt } from './frame-owed';
import { shownFit, type PreviewFit } from './preview-quality';
import { underlay } from './zoom-underlay';
import { viewable } from '../api';
import { bind, here, scoped } from '../scope';
import { pressing } from '../background';
import { stageFrame } from './stage-page';
import {
  frame,
  MAX_ZOOM,
  MIN_ZOOM,
  panBy,
  previewWheel,
  stepZoom,
  WHOLE,
  zoomAt,
  zoomText,
  type Inset,
  type Size,
  type View as ZoomView,
} from './preview-view.ts';
import { nativeStageShown } from './stage-page';
import { restLost } from './element-hover';
import { pickTool } from './preview-pick';
import { setParamsView, snapping } from './params';

/** What the canvas hands to the zoom: a wheel (true when taken, before time takes it), a pinch, the mouse moving (true
 * when its middle button is held: a drag that moves the canvas), and a drag with the hand (`hand`: by how far the
 * pointer moved since the last step, window points); positions in the frame's own points. */
export type FrameZoom = {
  wheel: (e: WheelEvent) => boolean;
  pinch: (e: PinchEvent) => void;
  middle: (e: MouseEvent) => boolean;
  hand: (dx: number, dy: number) => void;
};

/** How long a pinch, wheel or pan rests before the stage draws the frame at its new size, ms. */
const ZOOM_REST_MS = 160;

/** The view and what it was for: anything else shown starts whole. */
const kept = scoped<{ of: string; view: ZoomView }>({ of: '', view: WHOLE });
const shownNow = () => `${shownComposition()}|${reference()}`;

/** The pointer is over the preview's body: Space there takes the hand instead of playing at once (shortcuts.ts). */
export const overPreview = signal(false);
/** Nothing to move on the canvas (nothing shown, or compare mode's two frames), as the open preview says. */
let canvasOff: () => boolean = () => true;
/** The pointer moved over the frame a moment ago (`STILL_MS`): while it plays, the chip shows only then, so a zoomed-in
 * film plays with nothing over its corner. */
export const stirred = signal(false);
const STILL_MS = 1500;
let stillTimer: ReturnType<typeof setTimeout> | undefined;
export function stir() {
  stirred.set(true);
  clearTimeout(stillTimer);
  stillTimer = setTimeout(() => stirred.set(false), STILL_MS);
}
/** The middle button is held on the canvas: it moves it, the pointer a closed hand (preview.tsx). */
export const middleHeld = signal(false);
export const showTitleSafe = scoped(false);
/** The open preview's canvas, for the canvas zoom menu (ZoomMenu): how far in, and the moves it offers. Null when
 * there is nothing to zoom. */
export const canvasZoom = scoped<{ on: () => boolean; level: () => number; to: (z: number) => void; whole: () => void } | null>(null);
/** The hand is held: a drag on the canvas moves it instead of picking or drawing a box. */
export const previewHand = signal(false);
/** Whether the hand moved the canvas since it was taken: a tap of Space that moved nothing still plays when let go. */
let handMoved = false;
/**
 * Space over the preview, as in Figma, After Effects and the curve area: held, the hand moves the canvas with a drag;
 * a tap that moved nothing plays or pauses when it is let go (`spaceUp`). False when the pointer is elsewhere or
 * nothing is on the canvas, and Space plays at once. A second press puts down a hand whose release was not heard (the
 * focus moved away).
 */
export function spaceOverPreview(): boolean {
  if (previewHand()) {
    previewHand.set(false);
    return true;
  }
  if (!overPreview() || canvasOff()) return false;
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
 * The preview's canvas over a body of `room` points: where the frame and the part of it drawn are (`shown`), and the
 * handlers for the canvas and for the body around it. `off` says when there is nothing to zoom (nothing shown, or
 * compare mode's two frames); `whole`, that the frame shows whole for now, whatever its kept view.
 */
export function previewZoom(room: () => Size, off: () => boolean, inset?: Inset, whole: () => boolean = () => false) {
  canvasOff = off;
  const film = () => ({
    width: previewFormat()?.width ?? 16,
    height: previewFormat()?.height ?? 9,
  });
  const view = () => (!whole() && kept().of === shownNow() ? kept().view : WHOLE);
  const shown = computed(() => frame(room(), film(), view(), inset));
  // on a web view's page, a pinch, a wheel or a pan moves the picture the stage last drew (`held`), scaled and moved as
  // it goes; only once the hand rests (ZOOM_REST_MS, fingers off) is the stage told, and draws the frame sharp at the
  // new size once. Told at each step, a page drew its whole frame again for each (blurs and all), which in WebKit holds
  // the UI's thread: a pinch on an iPad went in jolts, as a scrub did. The native stage draws on its own thread and is
  // told at each step
  const held = signal<ReturnType<typeof frame> | null>(null);
  const w = here();
  let rest: ReturnType<typeof setTimeout> | undefined;
  const settle = () =>
    w.run(() => {
      if (pressing()) return void (rest = setTimeout(settle, ZOOM_REST_MS));
      held.set(null);
    });
  // where the whole frame is in the stage, which is only the part of it inside the body (the mask)
  stageFrame.set(
    computed(() => {
      const f = held() ?? shown();
      return { ...f.stage, viewportWidth: f.mask.width, viewportHeight: f.mask.height };
    }),
  );
  // the share of the film's pixels the screen shows it at, fitted whole: the size its seconds bake at (preview-quality.ts)
  const fit = computed<PreviewFit | null>((last: PreviewFit | null | undefined) => {
    if (layoutDragging() && last != null) return last;
    const r = room();
    if (r.width <= 0 || r.height <= 0 || !previewFormat()?.width) return null;
    const dpr = pixelRatio();
    return { share: (frame(r, film(), WHOLE, inset).image.width * uiZoom() * dpr) / film().width, dpr };
  });
  shownFit.set(fit);
  const set = (v: ZoomView) => {
    clearTimeout(rest);
    held.set(null);
    kept.set({ of: shownNow(), view: v });
  };
  const glide = (v: ZoomView) => {
    // a frame light to draw is drawn sharp at each step; only a heavy one on a page, where it would hold the UI, is held
    if (!held() && (untracked(nativeStageShown) || !w.run(() => heavyAt(untracked(playhead))))) return set(v);
    if (!held()) held.set(shown());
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
    return { width: h.mask.width, height: h.mask.height, x: m.stage.x - h.stage.x * k, y: m.stage.y - h.stage.y * k, k };
  });
  // a point of the frame (its own points, at this zoom) in the body's
  const inRoom = (p: { x: number; y: number }) => ({
    x: shown().image.x + p.x,
    y: shown().image.y + p.y,
  });
  const zoomBy = (k: number, at?: { x: number; y: number }) => glide(zoomAt(room(), film(), shown().view, shown().view.zoom * k, at, inset));
  const moveBy = (dx: number, dy: number) => glide(panBy(room(), film(), shown().view, dx, dy, inset));
  /** A wheel the canvas takes (true): a zoom over the canvas about the pointer (`at`, the body's points), elsewhere about
   * the middle of the frame; any other wheel but Alt's moves the canvas. */
  const wheel = (e: WheelEvent, at?: { x: number; y: number }) => {
    if (off()) return false;
    const m = previewWheel(e);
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
        middleHeld.set(false);
        return false;
      }
      middleHeld.set(!off());
      if (from && !off()) moveBy(e.pagePosition.x - from.x, e.pagePosition.y - from.y);
      from = e.pagePosition;
      return true;
    },
    hand: (dx, dy) => {
      handMoved = true;
      moveBy(dx, dy);
    },
  };
  // as After Effects reads it: points on screen per film pixel (100 %: the film at its own size), not the share of the
  // frame fitted that the view keeps. Until the composition's size is read, the share fitted stands in for it
  const pixels = () => previewFormat()?.width ?? 0;
  const scale = () => (pixels() > 0 ? shown().image.width / pixels() : shown().view.zoom);
  canvasZoom.set({
    on: () => !off(),
    level: scale,
    to: (z: number) =>
      !off() && set(zoomAt(room(), film(), shown().view, pixels() > 0 && shown().fitWidth > 0 ? (z * pixels()) / shown().fitWidth : z, undefined, inset)),
    whole: () => set(WHOLE),
  });
  return {
    shown,
    gliding,
    scale,
    /** During playback, hide the controls once the pointer is still. */
    chip: () => !off() && !layoutDragging() && (!playing() || (overPreview() && stirred())),
    onFrame,
    step: (dir: 1 | -1) => set(zoomAt(room(), film(), shown().view, stepZoom(shown().view.zoom, dir), undefined, inset)),
    whole: () => set(WHOLE),
    /** The body's handlers around the canvas: a wheel the canvas does not take (Alt's) goes to `scrub`; a pinch zooms;
     * the pointer over it and Space let go there drive the hand. */
    body: (scrub: (e: WheelEvent) => void) => ({
      onWheel: bind((e: WheelEvent) => wheel(e) || scrub(e)),
      onPinch: bind((e: PinchEvent) => !off() && zoomBy(1 + e.delta)),
      onMouseEnter: () => overPreview.set(true),
      onMouseLeave: () => overPreview.set(false),
      onKeyUp: (e: KeyEvent) => e.key === ' ' && spaceUp(),
    }),
  };
}

/** The canvas: the body's whole room, and on it the frame. The stage is drawn only where the frame is inside the room
 * (`stage-mask`); the children are the frame's own (what is drawn over the stage: outlines, handles, the canvas that
 * takes presses), at the frame's place and zoomed size and not cut to it, so what lies outside the frame is still
 * outlined there. The chip over the corner while the pointer is there (`chip`). */
export function ZoomedFrame(props: { zoom: ReturnType<typeof previewZoom>; stage?: JSX.Element; children?: JSX.Element }) {
  const f = () => props.zoom.shown();
  return (
    <View
      class="overflow-hidden"
      style={{ width: f().room.width, height: f().room.height, cursor: ARROW }}
      onStartShouldSetResponder={() => true}
      testID="stage-canvas"
    >
      <View
        class="absolute overflow-hidden"
        style={{ left: f().mask.left, top: f().mask.top, width: f().mask.width, height: f().mask.height }}
        testID="stage-mask"
      >
        {/* while a zoom or pan holds the stage, the whole frame's picture under it: what the held stage never drew shows
        that instead of nothing (zoom-underlay.ts) */}
        <If when={props.zoom.gliding() && underlay()?.t === playhead()}>
          <Image
            src={viewable(underlay()?.url ?? '')}
            style={{ position: 'absolute', left: f().stage.x, top: f().stage.y, width: f().stage.width, height: f().stage.height }}
            testID="stage-underlay"
          />
        </If>
        {/* the stage is the part of the frame that shows, not the whole zoomed frame: it is told where the frame is in it
        (preview-stage.ts sendView) */}
        {props.stage}
      </View>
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
        <If when={showTitleSafe() && canvasZoom()?.on()}>
          <Canvas
            class="absolute"
            draw={(cx, size) => {
              cx.clearRect(0, 0, size.width, size.height);
              cx.strokeStyle = token('primary') as string;
              cx.strokeRect(0.5, 0.5, size.width - 1, size.height - 1);
            }}
            style={{
              pointerEvents: 'none',
              left: f().image.width * 0.05,
              top: f().image.height * 0.05,
              width: f().image.width * 0.9,
              height: f().image.height * 0.9,
            }}
            testID="preview-safe-area"
          />
        </If>
      </View>
      {/* with the hand held (Space) or the hand tool on, a drag anywhere on the canvas moves it, and picks nothing */}
      <If when={previewHand() || pickTool() === 'hand'}>
        <HandLayer move={props.zoom.onFrame.hand} />
      </If>
      <If when={props.zoom.chip()}>
        <ZoomChip zoom={f().view.zoom} step={props.zoom.step} whole={props.zoom.whole} />
      </If>
    </View>
  );
}

/** Over the canvas while the hand is held: an open hand, closed while it drags the canvas. */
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
      onMouseMove={bind(restLost)}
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

/** Over the canvas's bottom right corner: how far in, a step either way, back to the frame fitted, and the magnet. */
export function ZoomChip(props: { zoom: number; step: (dir: 1 | -1) => void; whole: () => void }) {
  return (
    <View
      class="absolute bottom-(--space-2) right-(--space-5) flex-row items-center gap-(--space-1) rounded-(--radius-full) bg-surface-container-high p-(--space-1) shadow-md"
      onMouseMove={stir}
      testID="zoom-chip"
    >
      <IconButton
        icon="zoom-out"
        label={tr('preview.zoom_out')}
        size="sm"
        disabled={props.zoom <= MIN_ZOOM + 1e-3}
        onPress={() => props.step(-1)}
        testID="zoom-out"
      />
      <ZoomMenu />
      <IconButton icon="zoom-in" label={tr('preview.zoom_in')} size="sm" disabled={props.zoom >= MAX_ZOOM} onPress={() => props.step(1)} testID="zoom-in" />
      <IconButton icon="scan" label={tr('preview.zoom_fit')} size="sm" onPress={props.whole} testID="zoom-fit" />
      {/* the magnet, the same as the play bar's and the timeline's (S): an element dragged on the frame lines up with
          the frame's and the other elements' edges and centres */}
      <IconButton
        icon="magnet"
        size="sm"
        selected={snapping()}
        label={snapping() ? tr('preview.snap_on') : tr('preview.snap_off')}
        onPress={() => setParamsView({ snap: !snapping() })}
        testID="canvas-snap"
      />
    </View>
  );
}

/** The stops the canvas zoom menu offers, beside the whole frame fitted (适合). */
const MENU_STOPS = [0.25, 0.5, 1, 2, 4];

/** The preview canvas zoom, as After Effects' magnification menu: how far in the canvas is, and the frame fitted (Shift
 * + 1) or a stop from it (Shift + 0 for 100 %). Shown while there is a canvas to zoom (canvasZoom). */
function ZoomMenu() {
  const open = signal(false);
  const z = () => canvasZoom();
  const pick = (f: () => void) => {
    f();
    open.set(false);
  };
  return (
    <If when={z()?.on()}>
      <Popover
        open={open()}
        onOpenChange={({ open: o }) => open.set(o)}
        placement="top"
        align="end"
        offset={6}
        popupClass="gap-(--space-1) rounded-(--radius) bg-surface-container-highest p-(--space-2) shadow-lg"
        trigger={
          <View
            testID="zoom-menu"
            accessibilityLabel={tr('preview.zoom')}
            tooltip={<Hint off={open()}>{tr('preview.zoom')}</Hint>}
            class="h-8 min-w-10 flex-row items-center justify-center rounded-(--radius-full) hover:bg-accent"
          >
            <Text class="tabular-nums text-(length:--type-label-medium) font-medium text-foreground" testID="zoom-level">
              {zoomText(z()!.level())}
            </Text>
          </View>
        }
      >
        <Button label={`${tr('preview.zoom_fit')}  ⇧1`} variant="text" size="sm" onPress={() => pick(() => z()!.whole())} testID="zoom-menu-fit" />
        {MENU_STOPS.map((stop) => (
          <Button
            label={stop === 1 ? `${zoomText(stop)}  ⇧0` : zoomText(stop)}
            variant="text"
            size="sm"
            onPress={() => pick(() => z()!.to(stop))}
            testID={`zoom-menu-${Math.round(stop * 100)}`}
          />
        ))}
      </Popover>
    </If>
  );
}
