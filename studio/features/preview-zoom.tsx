// The preview's zoom in the Studio: the view kept per thing shown, the gestures that change it and the chip over a
// zoomed-in frame. The rules (framing, zoom about the pointer, which wheel does what) are in preview-view.ts.
import { computed, Text, View, type JSX, type MouseEvent, type PinchEvent, type WheelEvent } from 'nsh';
import { ARROW } from '../ui/cursors';
import { t as tr } from 'nsh/i18n';
import { IconButton } from '../ui/button';
import { asset, composition, reference, timeline } from '../store';
import { scoped } from '../scope';
import { frame, isZoomed, MAX_ZOOM, panBy, previewWheel, stepZoom, WHOLE, zoomAt, zoomText, type Size, type View as ZoomView } from './preview-view.ts';

/** What the frame hands to the zoom: a wheel (true when taken, before time takes it), a pinch, and the mouse moving
 * (true when its middle button is held: a drag that moves the picture); positions in the frame's own points. */
export type FrameZoom = { wheel: (e: WheelEvent) => boolean; pinch: (e: PinchEvent) => void; middle: (e: MouseEvent) => boolean };

/** The view and what it was for: anything else shown starts whole. */
const kept = scoped<{ of: string; view: ZoomView }>({ of: '', view: WHOLE });
const shownNow = () => `${composition()}|${asset()}|${reference()}`;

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
  const set = (v: ZoomView) => kept.set({ of: shownNow(), view: v });
  // a point of the frame (its own points, at this zoom) in the body's
  const inRoom = (p: { x: number; y: number }) => ({
    x: shown().mask.left + shown().image.x + p.x,
    y: shown().mask.top + shown().image.y + p.y,
  });
  const zoomBy = (k: number, at?: { x: number; y: number }) => set(zoomAt(room(), film(), shown().view, shown().view.zoom * k, at));
  const moveBy = (dx: number, dy: number) => set(panBy(room(), film(), shown().view, dx, dy));
  /** A wheel the zoom takes (true): over the frame about the pointer (`at`, the body's points), around it about the middle. */
  const wheel = (e: WheelEvent, at?: { x: number; y: number }) => {
    if (off()) return false;
    const m = previewWheel(e, zoomed());
    if (!m) return false;
    if ('zoom' in m) zoomBy(m.zoom, at);
    else moveBy(m.pan.x, m.pan.y);
    return true;
  };
  // where a middle-button drag was a moment ago, in the window's points
  let from: { x: number; y: number } | null = null;
  const onFrame: FrameZoom = {
    wheel: (e) => wheel(e, inRoom(e.position)),
    pinch: (e) => !off() && zoomBy(1 + e.delta, inRoom(e.position)),
    middle: (e) => {
      if (e.pressedButton !== 'middle') {
        from = null;
        return false;
      }
      if (from && zoomed()) moveBy(e.pagePosition.x - from.x, e.pagePosition.y - from.y);
      from = e.pagePosition;
      return true;
    },
  };
  return {
    shown,
    zoomed,
    onFrame,
    /** Around the frame: a wheel (true when taken) and a pinch, about the middle of what shows. */
    wheel: (e: WheelEvent) => wheel(e),
    pinch: (e: PinchEvent) => !off() && zoomBy(1 + e.delta),
    step: (dir: 1 | -1) => set(zoomAt(room(), film(), shown().view, stepZoom(shown().view.zoom, dir))),
    whole: () => set(WHOLE),
  };
}

/** The frame's box: the whole frame at 1×; zoomed in, the frame cut to the body, the part shown where the view is, and
 * the chip over its corner. The children are the frame's own (the stage and what is drawn over it), at the zoomed size. */
export function ZoomedFrame(props: { zoom: ReturnType<typeof previewZoom>; children?: JSX.Element }) {
  const f = () => props.zoom.shown();
  return (
    <View
      class="overflow-hidden"
      style={{ width: f().mask.width, height: f().mask.height, cursor: ARROW }}
      onStartShouldSetResponder={() => true}
      testID="stage-mask"
    >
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
      <If when={props.zoom.zoomed()}>
        <ZoomChip zoom={f().view.zoom} step={props.zoom.step} whole={props.zoom.whole} />
      </If>
    </View>
  );
}

/** Over a zoomed-in frame's bottom right corner: how far in, a step either way, and back to the whole frame. */
export function ZoomChip(props: { zoom: number; step: (dir: 1 | -1) => void; whole: () => void }) {
  return (
    <View
      class="absolute bottom-(--space-2) right-(--space-2) flex-row items-center gap-(--space-1) rounded-(--radius-full) bg-surface-container-high p-(--space-1) shadow-md"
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
