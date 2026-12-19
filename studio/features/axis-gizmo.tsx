// The 3D handles of an element in depth picked alone (#2000), over the transform box (transform-box.tsx): three arrows
// from its anchor and three rings about the point it turns about, X red, Y green, Z blue, along the axes of the space
// its camera sees it in or its own (axis-space.tsx). A press takes, in this order: an arrow (its shaft's outer four
// fifths or its tip: core/axis-handles.ts grabAxis), a ring (core/axis-rings.ts grabRing), then the transform box (its
// handles, turn handle, anchor and body); within each, the nearest, the last drawn on a tie (Z). A drag on an arrow
// moves it along that axis only, on a ring turns it about that axis only (Shift: by 15°, the transform box's step; a
// ring that only changes its rotate lands it on a multiple of 15°), held and written once (held-axis.ts); a ring seen
// nearly edge on is a line, dragged along. While it is dragged, the value is shown by the pointer in the tooltip's look
// (px along the arrow, degrees round the ring), and the arrows and rings it does not drag step aside.
import { token, untracked, View, Text, type CanvasRenderingContext2D } from 'nsh';
import { t as tr } from 'nsh/i18n';
import type { Pt } from '../../core/preview-boxes.ts';
import { AXES, axisDrag, grabAxis, handlesOf, movedPivot, type Axis, type Handle } from '../../core/axis-handles.ts';
import { axesOf, grabRing, gripOf, ringMark, ringsOf, ringTurn, turnedAngles, type Ring, type RingGrip } from '../../core/axis-rings.ts';
import { TURN_STEP } from '../../core/transform-gesture.ts';
import { scoped } from '../scope';
import { playhead, timelineComposition } from '../store';
import type { Point } from '../ui/spot';
import { dragCursor, turnCursor, type Cursor } from '../ui/cursors';
import { previewFormat } from './preview-format';
import { axisSpace } from './axis-space';
import { DRAG_SLOP } from './double-press';
import { axisShown, cancelAxis, dropAxis, holdAxis, type AxisDrag, type AxisMove } from './held-axis';
import { drawnRevision, trace } from './preview-stage';
import { followed } from './stage-follow';
import { viewpointN } from './viewpoint';
import { rows } from './timeline-rows';
import type { PreviewBox } from '../../core/preview-boxes.ts';

/** How long an arrow is on screen (points), its head, a ring's radius across its wide side, and a handle's reach. */
const ARROW = 64;
const HEAD = 7;
const RING = 92;
const REACH = 7;
const COLOUR: Record<Axis, 'label-red' | 'label-green' | 'label-blue'> = { x: 'label-red', y: 'label-green', z: 'label-blue' };
/** Whether boxes the stage said after load `n` are of the load on now: that load drawn, and none asked since (a load
 * since, by an undo, an agent's write or a cut moved, draws its own handles once the stage answers). */
const loadOn = (n: number | undefined) => n !== undefined && drawnRevision() === n && (trace()?.seq ?? n) === n;

/** The picked element's handles (frame pixels; k: screen points per frame pixel), when one element in depth is picked
 * alone (`picked`: the transform box's boxes): none for several, for a flat one, a fixed one, a camera or a null (the
 * stage gives those no depth); no rings where it says nothing of its turn. */
export function gizmoOf(picked: PreviewBox[], k: number): { id: string; box: PreviewBox; arrows: Handle[]; rings: Ring[] } | null {
  const b = picked.length === 1 ? picked[0]! : null;
  // drawn from the load on now only (the stage answers boxes after each load), measured from the viewpoint on now
  // (#1769: boxes from another are not taken, formal/frame-gesture/Viewpoint.tla AxisSeenAsShown)
  if (!b?.depth || !loadOn(followed()?.load) || (followed()?.viewpoint ?? 0) !== viewpointN()) return null;
  const space = axisSpace();
  const axes = axesOf(b.depth, space) ?? axesOf(b.depth, 'world')!;
  return { id: b.id, box: b, arrows: handlesOf(b.depth, ARROW / k, axes), rings: ringsOf(b.depth, RING / k, space) };
}

/** The drag on now: its press, where it began and where the pointer is (frame pixels), its last good move, and on a
 * ring how it is read. */
type Pull = { drag: AxisDrag; from: Pt; to: Pt; moved: AxisMove | null; grip?: RingGrip };
const pulling = scoped<Pull | null>(null);
/** Whether a handle is being dragged past the slop (the pick toolbar keeps out of the way). */
export const gizmoDragging = () => !!pulling()?.moved;

/** A press on a handle (picked: the transform box's boxes): the drag along or about its axis begins, nothing drawn
 * until it moves. */
export function gizmoPress(e: Point, k: number, picked: () => PreviewBox[]): boolean {
  const name = untracked(timelineComposition);
  // none from a load since replaced (an undo, an agent's write, a cut moved; gizmoOf): the box takes the press
  const on = untracked(() => gizmoOf(picked(), k));
  if (!name || !on?.box.depth) return false;
  const p: Pt = [e.locationX / k, e.locationY / k];
  const base = {
    composition: name,
    element: on.id,
    at: +Math.max(0, untracked(playhead)).toFixed(4),
    depth: on.box.depth,
    space: untracked(axisSpace),
    version: untracked(rows)?.version ?? null,
  };
  // the arrows come first, then the rings
  const h = grabAxis(on.arrows, p, REACH / k);
  if (h) {
    pulling.set({ drag: { ...base, handle: h }, from: p, to: p, moved: null });
    return true;
  }
  const g = grabRing(on.rings, p, REACH / k);
  const grip = g && gripOf(on.box.depth, g, p);
  if (!g || !grip) return false;
  pulling.set({ drag: { ...base, turning: g }, from: p, to: p, moved: null, grip });
  return true;
}

/** The pointer moved: whether a handle's drag has it. */
export function gizmoMove(e: Point, k: number): boolean {
  const a = untracked(pulling);
  if (!a) return false;
  const to: Pt = [e.locationX / k, e.locationY / k];
  if (!a.moved && Math.hypot(to[0] - a.from[0], to[1] - a.from[1]) * k < DRAG_SLOP) return true;
  const d = a.drag;
  let m: AxisMove | null = null;
  if (d.handle) {
    // read onto the axis; where it cannot be (past the axis's vanishing point, behind the eye) the last good place stays
    const r = axisDrag(d.depth, d.handle, a.from, to);
    m = r && { by: r.by, shift: r.shift };
  } else if (a.grip) {
    const turned = turnOf(a, to, !!e.modifiers?.shift);
    const angles = turned === null ? null : turnedAngles(d.depth, d.turning.n, turned);
    m = angles && { by: turned!, angles };
  }
  m ??= a.moved ?? (d.handle ? { by: 0, shift: [0, 0, 0] } : { by: 0, angles: d.depth.turn!.angles });
  pulling.set({ ...a, to, moved: m });
  holdAxis(d, m);
  return true;
}

/** How far round the ring the pointer at `to` has turned it (degrees); Shift by 15°, and a ring that changes only its
 * rotate (its own z) to a multiple of 15° of it. */
function turnOf(a: Pull, to: Pt, snap: boolean): number | null {
  const d = a.drag;
  const t = ringTurn(d.depth, a.grip!, to, a.moved?.by ?? 0);
  if (t === null || !snap) return t;
  if (d.space !== 'local' || d.turning!.axis !== 'z') return Math.round(t / TURN_STEP) * TURN_STEP;
  // its own z: the turn is its rotate alone, one way or the other (mirrored, its z is the other way)
  const was = d.depth.turn!.angles[2];
  const way = Math.sign((turnedAngles(d.depth, d.turning!.n, 1)?.[2] ?? was + 1) - was) || 1;
  return way * (Math.round((was + way * t) / TURN_STEP) * TURN_STEP - was);
}

/** The pointer let go: a drag is written, one change. Whether a handle had the press. */
export function gizmoRelease(): boolean {
  const a = untracked(pulling);
  if (!a) return false;
  pulling.set(null);
  if (a.moved) void dropAxis();
  return true;
}

/** The drag given up (Escape, the responder taken away): nothing written. */
export function gizmoCancel() {
  const a = untracked(pulling);
  pulling.set(null);
  if (a?.moved) cancelAxis();
}

/** The pointer's shape over a handle: the hand (closed while held), the turning one over a ring; null elsewhere. */
export function gizmoCursor(x: number, y: number, k: number, picked: () => PreviewBox[]): Cursor | null {
  const a = untracked(pulling);
  if (a) return a.drag.turning ? turnCursor(true) : dragCursor(true);
  const on = untracked(() => gizmoOf(picked(), k));
  if (!on) return null;
  if (grabAxis(on.arrows, [x / k, y / k], REACH / k)) return dragCursor(false);
  return grabRing(on.rings, [x / k, y / k], REACH / k) ? turnCursor(false) : null;
}

/** The handles on the transform box's canvas (s: screen points per frame pixel; at: a frame point to the canvas):
 * held, an arrow from where the drag has the anchor and drawn along its whole axis as a guide, a ring alone and
 * thicker; else every arrow and ring of the load on now. */
export function drawGizmo(c: CanvasRenderingContext2D, s: number, at: (p: Pt) => Pt, picked: PreviewBox[]) {
  const shown = axisShown();
  const on = gizmoOf(picked, s);
  if (!on?.box.depth) return;
  const mine = shown && shown.drag.element === on.id ? shown : null;
  const pulled = mine?.drag ?? pulling()?.drag;
  let arrows = on.arrows;
  let rings = on.rings;
  if (mine?.drag.handle) {
    const d = mine.drag;
    const depth = { ...d.depth, pivot: movedPivot(d.depth, d.handle.dir, mine.move.by) };
    arrows = handlesOf(depth, ARROW / s, axesOf(d.depth, d.space) ?? undefined);
    rings = [];
  } else if (pulled?.turning) {
    arrows = [];
    rings = [pulled.turning];
  }
  for (const g of rings) {
    c.strokeStyle = token(COLOUR[g.axis]) as string;
    c.lineWidth = pulled?.turning?.axis === g.axis ? 3 : 1.5;
    c.beginPath();
    g.points.forEach((p, i) => {
      const [x, y] = at(p);
      if (i) c.lineTo(x, y);
      else c.moveTo(x, y);
    });
    c.stroke();
  }
  for (const a of AXES) {
    const h = arrows.find((x) => x.axis === a);
    if (!h) continue;
    const colour = token(COLOUR[a]) as string;
    const [fx, fy] = at(h.from);
    const [tx, ty] = at(h.to);
    c.strokeStyle = colour;
    c.fillStyle = colour;
    const held = pulled?.handle?.axis === a;
    if (held) {
      c.setLineDash([4, 4]);
      c.lineWidth = 1;
      c.beginPath();
      c.moveTo(fx - (tx - fx) * 8, fy - (ty - fy) * 8);
      c.lineTo(fx + (tx - fx) * 8, fy + (ty - fy) * 8);
      c.stroke();
      c.setLineDash([]);
    }
    c.lineWidth = held ? 3 : 2;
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
}

/** Where each handle can be taken, for assistive technologies and tests (an arrow three quarters along it, a ring at
 * the point of it a press takes farthest from the arrows), in the frame's points (`TransformBox`'s place), taking no
 * presses (the frame under it does); and while a handle is dragged, its value by the pointer, in the tooltip's look. */
export function AxisMarks(props: { width: number; picked: () => PreviewBox[] }) {
  const k = () => props.width / (previewFormat()?.width ?? 1920);
  const marks = () => {
    if (axisShown() || pulling()) return [];
    const on = gizmoOf(props.picked(), k());
    if (!on) return [];
    const arrows = on.arrows.map((h) => ({
      id: 'axis-handle-' + h.axis,
      at: [h.from[0] + 0.75 * (h.to[0] - h.from[0]), h.from[1] + 0.75 * (h.to[1] - h.from[1])] as Pt,
      label: tr('preview.axis_handle', { axis: h.axis.toUpperCase() }),
    }));
    const rings = on.rings.flatMap((g) => {
      const at = ringMark(g, on.rings, on.arrows, REACH / k());
      return at ? [{ id: 'axis-ring-' + g.axis, at, label: tr('preview.axis_ring', { axis: g.axis.toUpperCase() }) }] : [];
    });
    return [...arrows, ...rings];
  };
  const readout = () => {
    const p = pulling();
    const m = p?.moved;
    if (!p || !m) return null;
    const axis = (p.drag.handle ?? p.drag.turning)!.axis.toUpperCase();
    const n = +m.by.toFixed(1);
    return { at: p.to, text: `${axis}  ${n > 0 ? '+' : ''}${n}${p.drag.turning ? '°' : ' px'}`, axis };
  };
  return (
    <>
      {marks().map((m) => (
        <View
          class="absolute"
          style={{ left: m.at[0] * k() - 2, top: m.at[1] * k() - 2, width: 4, height: 4, pointerEvents: 'none' }}
          testID={m.id}
          accessibilityLabel={m.label}
        />
      ))}
      <If when={readout()}>
        {(r) => (
          <View
            class="absolute rounded-(--radius-sm) bg-inverse-surface px-(--space-3) py-(--space-2)"
            style={{ left: r().at[0] * k() + 14, top: r().at[1] * k() + 14, pointerEvents: 'none' }}
            testID="axis-readout"
            accessibilityLabel={tr('preview.axis_readout', { axis: r().axis })}
            accessibilityValue={{ text: r().text }}
          >
            <Text class="text-(length:--type-body-small) leading-(--type-body-small-line) text-inverse-on-surface tabular-nums">{r().text}</Text>
          </View>
        )}
      </If>
    </>
  );
}
