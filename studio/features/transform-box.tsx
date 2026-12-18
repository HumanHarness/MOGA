import { previewFormat } from './preview-format';
// The transform box on the frame (docs/decisions/timeline.md §7.19), as in After Effects: the picked elements' boxes as drawn,
// with eight scale handles, the anchor and a turn handle above it. A drag on an element moves it (snapping to the frame's
// edges and centre and to the other elements'), on a handle scales it (Alt: from the centre), on the turn handle or just
// outside a corner turns it (Shift: 15°), on
// the anchor with ⌘ or Ctrl held moves the anchor alone; several picked elements share one box. While dragging, the stage draws the change
// (tuned, not written); on release it is written in one change (transform_elements), one undo. The boxes come from the
// renderer (core/preview-boxes.ts): the WebView stage's today, the wgpu engine's later; the gestures are core/transform-gesture.ts.
// An element in depth picked alone also shows three arrows from its anchor, X red, Y green, Z blue, along the axes of the
// space its camera sees it in (core/axis-handles.ts, #2000): a press on one (they come before the box) drags it along
// that axis only, held and written once (held-axis.ts).
import { Canvas, token, untracked, View } from 'nsh';
import { t as tr } from 'nsh/i18n';
import type { PreviewBox, PreviewBoxes, Pt, Quad } from '../../core/preview-boxes.ts';
import { anchorAt, changed, dragTo, grab, handleBox, handles, turnHandle, type Grab, type Guide } from '../../core/transform-gesture.ts';
import { here, scoped } from '../scope';
import { playhead, selection, timelineComposition } from '../store';
import type { Point } from '../ui/spot';
import { dragCursor, resizeCursor, turnCursor, type Cursor } from '../ui/cursors';
import { picksOf } from './feedback';
import { cancelTransform, dropTransform, holdTransform, transformShown, type TransformDrag } from './held-transform';
import { DRAG_SLOP } from './double-press';
import { drawn, drawnRevision, pickAt, trace } from './preview-stage';
import { followed } from './stage-follow';
import { rows } from './timeline-rows';
import { pathCancel, pathMove, pathPress, pathRelease } from './motion-path';
import { AXES, axisDrag, grabAxis, handlesOf, movedPivot, type Axis, type Handle } from '../../core/axis-handles.ts';
import { axisShown, cancelAxis, dropAxis, holdAxis, type AxisDrag, type AxisMove } from './held-axis';

/** A handle's size and its reach, and how far above the box the turn handle is (screen points). */
const HANDLE = 8;
const REACH = 7;
const STEM = 24;
/** How long an axis handle's arrow is on screen (points), and its head. */
const ARROW = 64;
const HEAD = 7;
const AXIS_COLOUR: Record<Axis, 'label-red' | 'label-green' | 'label-blue'> = { x: 'label-red', y: 'label-green', z: 'label-blue' };
/** Whether boxes the stage said after load `n` are of the load on now: that load drawn, and none asked since (a load
 * since, by an undo, an agent's write or a cut moved, draws its own arrows once the stage answers). */
const loadOn = (n: number | undefined) => n !== undefined && drawnRevision() === n && (trace()?.seq ?? n) === n;

/** The WebView stage as a preview renderer: the boxes it follows on the frame shown, and what is under a point. */
export const webBoxes: PreviewBoxes = {
  boxes: async (_t, ids) => (untracked(followed)?.boxes ?? []).flatMap((b) => (b.frame && ids.includes(b.layer) ? [b.frame] : [])),
  hit: async (_t, x, y) => ((await pickAt(x, y))?.layers ?? []).map((l) => l.layer),
};

/** The picked elements' boxes as the stage draws them now (an element's, with its turned box, on screen). */
export function pickedBoxes(): PreviewBox[] {
  const picks = picksOf(selection()).map((p) => p.layer);
  return (followed()?.boxes ?? []).flatMap((b) => (b.frame && picks.includes(b.layer) ? [b.frame] : []));
}

/** The picked element's arrows (frame pixels; k: screen points per frame pixel), when one element in depth is picked
 * alone: none for several, for a flat one, a fixed one, a camera or a null (the stage gives those no depth). */
export function axisHandles(k: number): { id: string; handles: Handle[]; box: PreviewBox } | null {
  const bs = pickedBoxes();
  const b = bs.length === 1 ? bs[0]! : null;
  // drawn from the load on now only (the stage answers boxes after each load)
  if (!b?.depth || !loadOn(followed()?.load)) return null;
  return { id: b.id, box: b, handles: handlesOf(b.depth, ARROW / k) };
}

/** The arrow drag on now: its press, where it began (frame pixels) and its last good move. */
type Pull = { drag: AxisDrag; from: Pt; moved: AxisMove | null };
const pulling = scoped<Pull | null>(null);

type Drag = { held: TransformDrag; grab: Grab; from: Pt; others: Quad[]; moved: boolean; guides: Guide[] };
const dragging = scoped<Drag | null>(null);
/** Whether the picked elements are being moved, scaled or turned on the frame (the pick toolbar keeps out of the way). */
export const transforming = () => !!dragging()?.moved || !!pulling()?.moved;

const frameSize = () => ({ w: untracked(previewFormat)?.width ?? 1920, h: untracked(previewFormat)?.height ?? 1080 });

/** A press on the frame (k: screen points per frame pixel): whether the transform box takes it. */
export function transformPress(e: Point, k: number): boolean {
  // a keyframe's square on the motion path is pressed before the box (motion-path.tsx)
  if (pathPress(e, k)) return true;
  if (axisPress(e, k)) return true;
  const boxes = untracked(pickedBoxes);
  // the composition on screen, a TSX tab's by its file's path (the operations take either)
  const name = untracked(timelineComposition);
  const g = name ? grab(boxes, [e.locationX / k, e.locationY / k], REACH / k, !!(e.modifiers?.platform || e.modifiers?.control), STEM / k) : null;
  if (!g || !name) return false;
  const held = { composition: name, at: +Math.max(0, untracked(playhead)).toFixed(4), boxes, version: untracked(rows)?.version ?? null };
  const d: Drag = { held, grab: g, from: [e.locationX / k, e.locationY / k], others: [], moved: false, guides: [] };
  dragging.set(d);
  // the other elements' boxes, to snap a move to
  if (g.kind === 'move') {
    const w = here();
    const ids = boxes.map((b) => b.id);
    void drawn().then((all) =>
      w.run(() => {
        if (untracked(dragging) !== d) return;
        d.others = (all ?? [])
          .filter((o) => !ids.includes(o.element))
          .map(({ box: b }): Quad => [
            [b.x, b.y],
            [b.x + b.w, b.y],
            [b.x + b.w, b.y + b.h],
            [b.x, b.y + b.h],
          ]);
      }),
    );
  }
  return true;
}

/** A press on one of the arrows: the drag along its axis begins (nothing drawn until it moves). */
function axisPress(e: Point, k: number): boolean {
  const name = untracked(timelineComposition);
  // none from a load since replaced (an undo, an agent's write, a cut moved; axisHandles): the box takes the press
  const on = untracked(() => axisHandles(k));
  if (!name || !on?.box.depth) return false;
  const p: Pt = [e.locationX / k, e.locationY / k];
  const h = grabAxis(on.handles, p, REACH / k);
  if (!h) return false;
  const at = +Math.max(0, untracked(playhead)).toFixed(4);
  pulling.set({
    drag: { composition: name, element: on.id, at, depth: on.box.depth, handle: h, version: untracked(rows)?.version ?? null },
    from: p,
    moved: null,
  });
  return true;
}

/** The pointer's shape over the frame, as transformCursor says: the arrow when null. */
export const frameCursor = scoped<Cursor | null>(null);
/** The pointer's shape over the frame at (x, y) (screen points; k: screen points per frame pixel): the resize arrows
 * along a handle's axis as the box is turned, the turning shape on the turn handle or just outside a corner, else none
 * (the frame keeps its arrow). */
export function transformCursor(x: number, y: number, k: number): Cursor | null {
  // an arrow: things picked up and moved, the hand (closed while held)
  if (untracked(pulling)) return dragCursor(true);
  const on = untracked(() => axisHandles(k));
  if (on && grabAxis(on.handles, [x / k, y / k], REACH / k)) return dragCursor(false);
  const d = untracked(dragging);
  if (d?.moved) return d.grab.kind === 'rotate' ? turnCursor(true) : d.grab.kind === 'scale' ? handleCursor(handleBox(d.held.boxes), d.grab) : null;
  const boxes = untracked(pickedBoxes);
  const g = grab(boxes, [x / k, y / k], REACH / k, false, STEM / k);
  if (g?.kind === 'rotate') return turnCursor(false);
  return g?.kind === 'scale' ? handleCursor(handleBox(boxes), g) : null;
}
/** A handle's arrows: the way it pulls on screen, from the box's middle through it, to the nearest of the four. */
function handleCursor(b: PreviewBox, g: { hx: number; hy: number }): Cursor {
  const h = handles(b).find((x) => x.hx === g.hx && x.hy === g.hy);
  if (!h) return 'default';
  const mid = middleOf(b);
  const deg = ((((Math.atan2(h.at[1] - mid[1], h.at[0] - mid[0]) * 180) / Math.PI) % 180) + 180) % 180;
  return resizeCursor(deg);
}
const middleOf = (b: PreviewBox): Pt => {
  const [tl, , br] = b.quad;
  return [(tl[0] + br[0]) / 2, (tl[1] + br[1]) / 2];
};

/** The pointer moved: once past the slop the drag is the box's, held (held-transform.ts). Whether it is. */
export function transformMove(e: Point, k: number): boolean {
  if (pathMove(e, k)) return true;
  const a = untracked(pulling);
  if (a) {
    const to: Pt = [e.locationX / k, e.locationY / k];
    if (!a.moved && Math.hypot(to[0] - a.from[0], to[1] - a.from[1]) * k < DRAG_SLOP) return true;
    // read onto the axis; where it cannot be (past the axis's vanishing point, behind the eye) the last good place stays
    const m = axisDrag(a.drag.depth, a.drag.handle, a.from, to) ?? a.moved ?? { by: 0, shift: [0, 0, 0] };
    pulling.set({ ...a, moved: m });
    holdAxis(a.drag, m);
    return true;
  }
  const d = untracked(dragging);
  if (!d) return false;
  const to: Pt = [e.locationX / k, e.locationY / k];
  if (!d.moved && Math.hypot(to[0] - d.from[0], to[1] - d.from[1]) * k < DRAG_SLOP) return false;
  const r = dragTo(d.held.boxes, d.grab, d.from, to, { shift: e.modifiers?.shift, alt: e.modifiers?.alt }, d.others, frameSize(), REACH / k);
  dragging.set({ ...d, moved: true, guides: r.guides });
  holdTransform(d.held, r.change);
  return true;
}

/** The pointer let go: a drag is written, one change. Whether there was one (else the press was a click). */
export function transformRelease(): boolean {
  if (pathRelease()) return true;
  const a = untracked(pulling);
  if (a) {
    pulling.set(null);
    if (a.moved) void dropAxis();
    return true;
  }
  const d = untracked(dragging);
  dragging.set(null);
  if (!d?.moved) return false;
  void dropTransform(d.held);
  return true;
}

export function transformCancel() {
  pathCancel();
  const a = untracked(pulling);
  pulling.set(null);
  if (a?.moved) cancelAxis();
  const d = untracked(dragging);
  dragging.set(null);
  if (d?.moved) cancelTransform(d.held);
}

/** The box, its handles and anchor, and the lines a move snapped to, over the frame (width: the frame's on screen) and,
 * given `area` (the canvas around it, in the frame's points), over that too: a box dragged off the frame keeps its
 * handles there. */
export function TransformBox(props: { width: number; area?: { x: number; y: number; w: number; h: number } }) {
  const k = () => props.width / (previewFormat()?.width ?? 1920);
  const boxes = () => {
    const held = transformShown();
    return held ? changed(held.boxes, held.change) : pickedBoxes();
  };
  const area = () => props.area ?? null;
  return (
    <Canvas
      class="absolute"
      style={
        area()
          ? { left: area()!.x, top: area()!.y, width: area()!.w, height: area()!.h, pointerEvents: 'none' }
          : { left: 0, top: 0, right: 0, bottom: 0, pointerEvents: 'none' }
      }
      testID="transform-box"
      accessibilityLabel={tr('preview.transform_box')}
      draw={(cx, size) => {
        cx.clearRect(0, 0, size.width, size.height);
        const bs = boxes();
        if (!bs.length) return;
        // drawn in the frame's points, its top left where the frame's is
        const [ox, oy] = [area()?.x ?? 0, area()?.y ?? 0];
        cx.save();
        cx.translate(-ox, -oy);
        const s = k();
        const edge = token('primary') as string;
        const at = ([x, y]: Pt): Pt => [x * s, y * s];
        const trace = (q: Quad, width: number) => {
          cx.beginPath();
          q.map(at).forEach(([x, y], i) => (i ? cx.lineTo(x, y) : cx.moveTo(x, y)));
          cx.closePath();
          cx.lineWidth = width;
          cx.strokeStyle = edge;
          cx.stroke();
        };
        // the lines a move snapped to, across the canvas
        cx.setLineDash([4, 4]);
        cx.lineWidth = 1;
        cx.strokeStyle = edge;
        for (const g of dragging()?.guides ?? []) {
          cx.beginPath();
          const across = g.axis === 'x';
          cx.moveTo(across ? g.at * s : ox, across ? oy : g.at * s);
          cx.lineTo(across ? g.at * s : ox + size.width, across ? oy + size.height : g.at * s);
          cx.stroke();
        }
        cx.setLineDash([]);
        if (bs.length > 1) for (const b of bs) trace(b.quad, 1);
        const box = handleBox(bs);
        trace(box.quad, 1.5);
        for (const h of handles(box, REACH / s)) {
          const [x, y] = at(h.at);
          cx.fillStyle = token('background') as string;
          cx.fillRect(x - HANDLE / 2, y - HANDLE / 2, HANDLE, HANDLE);
          cx.lineWidth = 1.5;
          cx.strokeRect(x - HANDLE / 2, y - HANDLE / 2, HANDLE, HANDLE);
        }
        // the turn handle: a ring on a stem above the middle of the top edge
        const turn = turnHandle(box, STEM / s);
        const [fx, fy] = at(turn.from);
        const [tx, ty] = at(turn.at);
        cx.beginPath();
        cx.moveTo(fx, fy);
        cx.lineTo(tx, ty);
        cx.lineWidth = 1;
        cx.stroke();
        cx.beginPath();
        cx.arc(tx, ty, HANDLE / 2 + 1, 0, Math.PI * 2);
        cx.fillStyle = token('background') as string;
        cx.fill();
        cx.lineWidth = 1.5;
        cx.stroke();
        if (bs.length > 1) return cx.restore();
        const drawAxes = (c: typeof cx, s: number) => {
          // the arrows of an element in depth: held, from where the drag has its anchor, the arrow pulled drawn along
          // its whole axis as a guide
          const shown = axisShown();
          const on = axisHandles(s);
          if (!on?.box.depth) return;
          const d =
            shown && shown.drag.element === on.id
              ? { ...shown.drag.depth, pivot: movedPivot(shown.drag.depth, shown.drag.handle.dir, shown.move.by) }
              : on.box.depth;
          const hs = shown && shown.drag.element === on.id ? handlesOf(d, ARROW / s) : on.handles;
          const pulled = shown?.drag.handle.axis ?? pulling()?.drag.handle.axis;
          for (const a of AXES) {
            const h = hs.find((x) => x.axis === a);
            if (!h) continue;
            const colour = token(AXIS_COLOUR[a]) as string;
            const [fx, fy] = at(h.from);
            const [tx, ty] = at(h.to);
            c.strokeStyle = colour;
            c.fillStyle = colour;
            if (pulled === a) {
              c.setLineDash([4, 4]);
              c.lineWidth = 1;
              c.beginPath();
              c.moveTo(fx - (tx - fx) * 8, fy - (ty - fy) * 8);
              c.lineTo(fx + (tx - fx) * 8, fy + (ty - fy) * 8);
              c.stroke();
              c.setLineDash([]);
            }
            c.lineWidth = pulled === a ? 3 : 2;
            c.beginPath();
            c.moveTo(fx, fy);
            c.lineTo(tx, ty);
            c.stroke();
            const turn = Math.atan2(ty - fy, tx - fx);
            c.beginPath();
            c.moveTo(tx + Math.cos(turn) * HEAD, ty + Math.sin(turn) * HEAD);
            c.lineTo(tx + Math.cos(turn + 2.4) * HEAD, ty + Math.sin(turn + 2.4) * HEAD);
            c.lineTo(tx + Math.cos(turn - 2.4) * HEAD, ty + Math.sin(turn - 2.4) * HEAD);
            c.closePath();
            c.fill();
          }
        };
        // the anchor: a ring with a cross, as After Effects draws it
        const [ax, ay] = at(anchorAt(box));
        cx.beginPath();
        cx.arc(ax, ay, HANDLE / 2 + 1, 0, Math.PI * 2);
        cx.moveTo(ax - HANDLE, ay);
        cx.lineTo(ax + HANDLE, ay);
        cx.moveTo(ax, ay - HANDLE);
        cx.lineTo(ax, ay + HANDLE);
        cx.lineWidth = 1.5;
        cx.stroke();
        drawAxes(cx, s);
        cx.restore();
      }}
    />
  );
}

/** Where each arrow can be taken, for assistive technologies and tests: a point three quarters along it, in the
 * frame's points (`TransformBox`'s place), taking no presses (the frame under it does). */
export function AxisMarks(props: { width: number }) {
  const k = () => props.width / (previewFormat()?.width ?? 1920);
  const marks = () => (axisShown() || pulling() ? [] : (axisHandles(k())?.handles ?? []));
  return (
    <>
      {marks().map((h) => (
        <View
          class="absolute"
          style={{
            left: (h.from[0] + 0.75 * (h.to[0] - h.from[0])) * k() - 2,
            top: (h.from[1] + 0.75 * (h.to[1] - h.from[1])) * k() - 2,
            width: 4,
            height: 4,
            pointerEvents: 'none',
          }}
          testID={`axis-handle-${h.axis}`}
          accessibilityLabel={tr('preview.axis_handle', { axis: h.axis.toUpperCase() })}
        />
      ))}
    </>
  );
}
