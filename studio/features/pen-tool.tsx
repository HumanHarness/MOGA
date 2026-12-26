import { ShapeOverlay, cancelShape, moveShape, paintDraft, shapePress, shapeMove, shapeRelease } from './shape-tool';
import { Canvas, token } from 'nsh';
import { anchor, defaultPen, inLayer, pathAttrs, segments, type Anchor, type PenStyle, type XY } from '../../core/pen.ts';
import { freeId } from '../../core/tsx-tree.ts';
import { idsIn, isTrackTree } from '../../core/tsx-tracks.ts';
import { valueOf } from '../../core/tsx-values.ts';
import { scoped } from '../scope';
import { overlay } from './held-stage';
import { playhead, selection, timelineComposition } from '../store';
import type { Point } from '../ui/spot';
import { DRAG_SLOP } from './double-press';
import { tsxShown } from './stage-page';
import { addedIds, editTsx, tsxOpen } from './tsx-open';
import { pickTool, cameraTool } from './preview-pick';
import { followed } from './stage-follow';
import { colorOf } from './choices';
import { cancelEdit, deleteAnchors, editMove, editPress, editRelease, editView } from './pen-gesture';

type Draft = { file: string; start: number; layer: string | null; points: Anchor[]; held: boolean; closed?: boolean; style?: PenStyle };
const path = overlay<Draft>('pen', addPath);
const draft = path.draft;
export const penStyle = scoped(defaultPen);
export const drawingPath = () => !!current();
export function moveDrawing(from: string, to: string) {
  const d = draft();
  if (d?.file === from) path.hold({ ...d, file: to });
  moveShape(from, to);
}
export function resetPen() {
  cancelShape();
  cancelEdit();
  path.cancel();
}
export const canDraw = () => !!tsxShown() && !!tsxOpen() && !isTrackTree(tsxOpen()!.tree);
const active = () => cameraTool() === 'pen' && canDraw() && pickTool() !== 'hand';
const current = () => (draft()?.file === tsxShown() ? draft() : null);

export function penPress(e: Point, k: number) {
  if (cameraTool() === 'shape' && canDraw() && pickTool() !== 'hand') return shapePress(e, k, penStyle());
  if (!active()) return false;
  if (!current() && editPress(e, k)) return true;
  const p: XY = [e.locationX / k, e.locationY / k];
  const s = selection();
  const d = current() ?? { file: tsxShown()!, start: Math.max(0, playhead()), layer: s?.scope === 'layer' ? s.layer : null, points: [], held: false };
  const first = d.points[0]?.point;
  if (first && d.points.length >= 2 && Math.hypot(p[0] - first[0], p[1] - first[1]) * k <= 7) return finishPen(true);
  path.hold({ ...d, points: [...d.points, anchor(p)], held: true });
  return true;
}

export function penMove(e: Point, k: number) {
  if (shapeMove(e, k)) return;
  const d = current();
  if (!d) return editMove(e, k);
  if (!d?.held) return;
  const p = d.points.at(-1)!.point;
  const dx = e.locationX / k - p[0],
    dy = e.locationY / k - p[1];
  const last = Math.hypot(dx, dy) * k < DRAG_SLOP ? anchor(p) : anchor(p, dx, dy, e.modifiers?.alt, e.modifiers?.shift);
  path.hold({ ...d, points: [...d.points.slice(0, -1), last] });
}

export function penRelease(cancel = false) {
  const d = current();
  if (cancel || !canDraw() || cameraTool() !== 'shape' || pickTool() === 'hand') {
    if (cancelShape()) return;
  } else if (shapeRelease()) return;
  if (!d) return editRelease(cancel);
  if (!d?.held) return;
  if (cancel) undoPoint();
  else path.hold({ ...d, held: false });
}

export function undoPoint() {
  const d = current();
  if (!active()) return false;
  if (!d) return deleteAnchors();
  if (d.points.length > 1) path.hold({ ...d, held: false, points: d.points.slice(0, -1) });
  else path.cancel();
  return true;
}

export function finishPen(closed = false) {
  if (cancelShape()) return true;
  const d = current(),
    root = tsxOpen()?.tree.root[0];
  if (!d || !root) return active() && cancelEdit();
  cancelEdit();
  if (d.points.length < 2) path.cancel();
  else {
    path.hold({ ...d, closed, style: penStyle() });
    void path.commit();
  }
  return true;
}
async function addPath(d: Draft) {
  const tree = tsxOpen()?.tree,
    root = tree?.root[0];
  if (!tree || !root || d.file !== tsxShown()) return false;
  const picked = root.children.find((c) => c.tag === 'Layer' && c.id === d.layer);
  const box = followed()?.boxes.find((b) => b.layer === d.layer)?.frame;
  const offset = (attr: string) => {
    const v = valueOf(picked?.attrs[attr] ?? '{0}');
    return v.kind === 'number' ? v.n : NaN;
  };
  const x = offset('x'),
    y = offset('y');
  const translated =
    picked &&
    Number.isFinite(x + y) &&
    !['position', 'rotate', 'scale', 'scaleX', 'scaleY', 'parent', 'anchorX', 'anchorY', 'rotateX', 'rotateY'].some((a) => a in picked.attrs);
  const local =
    picked && box?.flat ? inLayer(d.points, box.matrix, [box.anchorX, box.anchorY]) : !box && translated ? inLayer(d.points, [1, 0, 0, 1, x, y], [0, 0]) : null;
  const layer = local ? picked : null;
  const id = freeId('path', new Set([...idsIn(tree), ...addedIds()]));
  const attrs: Record<string, string> = pathAttrs(local ?? d.points, !!d.closed, d.style);
  if (!layer) attrs.start = '{' + d.start + '}';
  return editTsx({ layer: layer?.id ?? null, edit: { edit: 'add', node: { tag: 'Path', id, attrs } } });
}

export function PenOverlay(props: { k: number; ax: number; ay: number }) {
  const view = () => (current() ? null : editView());
  const released = () => path.released().filter((d) => d.file === tsxShown() && playhead() >= d.start);
  return (
    <>
      {/* shown whatever tool is on: the path is finished, and only waits for the stage to draw it */}
      <If when={released().length > 0}>
        <Canvas
          class="absolute inset-0"
          style={{ pointerEvents: 'none' }}
          testID="pen-released"
          draw={(cx, size) => {
            cx.clearRect(0, 0, size.width, size.height);
            for (const d of released()) {
              const screen = ([x, y]: XY): XY => [x * props.k - props.ax, y * props.k - props.ay];
              cx.beginPath();
              cx.moveTo(...screen(d.points[0]!.point));
              for (const [, b, c, e] of segments(d.points, !!d.closed)) cx.bezierCurveTo(...screen(b), ...screen(c), ...screen(e));
              if (d.closed) cx.closePath();
              paintDraft(cx, d.style ?? defaultPen, !!d.closed, props.k);
            }
          }}
        />
      </If>
      <ShapeOverlay k={props.k} ax={props.ax} ay={props.ay} />
      <If when={active() && !!(current() || view())}>
        <Canvas
          class="absolute inset-0"
          style={{ pointerEvents: 'none' }}
          testID={current() ? 'pen-draft' : 'pen-edit'}
          draw={(cx, size) => {
            cx.clearRect(0, 0, size.width, size.height);
            const editing = view();
            const points = current()?.points ?? editing?.points;
            if (!points) return;
            const screen = ([x, y]: XY): XY => [x * props.k - props.ax, y * props.k - props.ay];
            const style = penStyle();
            const stroke = colorOf(style.stroke, timelineComposition());
            cx.strokeStyle = editing || stroke === 'transparent' ? (token('primary') as string) : stroke;
            cx.lineWidth = editing ? 1 : style.strokeWidth * props.k;
            cx.beginPath();
            cx.moveTo(...screen(points[0]!.point));
            for (const [, b, c, d] of segments(points, editing?.closed ?? false)) cx.bezierCurveTo(...screen(b), ...screen(c), ...screen(d));
            cx.stroke();
            cx.strokeStyle = cx.fillStyle = token('primary') as string;
            cx.lineWidth = 1;
            if (editing?.box) {
              const [x, y] = screen(editing.box[0]),
                [u, v] = screen(editing.box[1]);
              cx.strokeRect(Math.min(x, u), Math.min(y, v), Math.abs(u - x), Math.abs(v - y));
            }
            for (const [i, a] of points.entries()) {
              const [x, y] = screen(a.point);
              cx.beginPath();
              cx.moveTo(...screen(a.incoming));
              cx.lineTo(...screen(a.outgoing));
              cx.stroke();
              for (const h of [a.incoming, a.outgoing]) {
                const [u, v] = screen(h);
                cx.fillRect(u - 2, v - 2, 4, 4);
              }
              const r = a === points[0] ? 5 : 4;
              cx.fillRect(x - r, y - r, 2 * r, 2 * r);
              if (editing && !editing.ids.includes(i)) {
                cx.fillStyle = token('background') as string;
                cx.fillRect(x - r + 2, y - r + 2, 2 * r - 4, 2 * r - 4);
                cx.fillStyle = token('primary') as string;
              }
            }
          }}
        />
      </If>
    </>
  );
}
