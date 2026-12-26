import { Canvas, token } from 'nsh';
import type { PenStyle } from '../../core/pen.ts';
import { renamedShape, shapeEdit, type ShapeDraft } from './shape-gesture';
import { overlay } from './held-stage';
import { playhead, timelineComposition } from '../store';
import type { Point } from '../ui/spot';
import { colorOf } from './choices';
import { DRAG_SLOP } from './double-press';
import { shapeTag } from './shape-menu';
import { tsxShown } from './stage-page';
import { addedIds, editOrigin, editTsx, tsxOpen, tsxState } from './tsx-open';

type CanvasContext = Parameters<NonNullable<Parameters<typeof Canvas>[0]['draw']>>[0];
type Draft = ShapeDraft & { style: PenStyle };
const shape = overlay<Draft>('shape', addShape);
const draft = shape.draft;
export function moveShape(from: string, to: string) {
  const d = draft();
  const moved = renamedShape(d, from, to);
  if (d && moved && moved !== d) shape.hold({ ...moved, style: d.style });
}
export function cancelShape() {
  const held = !!draft();
  shape.cancel();
  return held;
}
export function shapePress(e: Point, k: number, style: PenStyle) {
  const file = tsxShown();
  const origin = file && editOrigin(file);
  if (!file || !origin) return cancelShape();
  shape.hold({ style, file, origin, tag: shapeTag(), start: Math.max(0, playhead()), x: e.locationX / k, y: e.locationY / k, bounds: null });
  return true;
}
export function shapeMove(e: Point, k: number) {
  const d = draft();
  if (!d) return false;
  const dx = e.locationX / k - d.x,
    dy = e.locationY / k - d.y;
  const size = Math.max(Math.abs(dx), Math.abs(dy));
  const equal = e.modifiers?.shift || d.tag === 'Polygon' || d.tag === 'Star';
  const w = equal ? size : Math.abs(dx),
    h = equal ? size : Math.abs(dy);
  const bounds =
    size * k < DRAG_SLOP || !w || !h
      ? null
      : e.modifiers?.alt
        ? { x: d.x, y: d.y, w: w * 2, h: h * 2 }
        : { x: d.x + (dx < 0 ? -w : w) / 2, y: d.y + (dy < 0 ? -h : h) / 2, w, h };
  shape.hold({ ...d, bounds });
  return true;
}
export function shapeRelease() {
  if (!draft()) return false;
  void shape.commit();
  return true;
}
async function addShape(d: Draft) {
  // A second release may precede the first write's reply and still see the old tree.
  const edit = shapeEdit(d, tsxShown(), tsxState().origin, tsxOpen()?.tree, d.style, addedIds());
  return edit ? editTsx(edit) : false;
}
/** Fill and stroke the current path as `paintAttrs` will save it. */
export function paintDraft(cx: CanvasContext, s: PenStyle, closed: boolean, k: number) {
  const paint = (v: string, fallback: 'primary' | 'primary-container') => {
    const css = colorOf(v, timelineComposition());
    return css === 'transparent' && v.startsWith('{') ? (token(fallback) as string) : css;
  };
  const filled = closed && s.fillOn;
  if (filled) {
    cx.fillStyle = paint(s.fill, 'primary-container');
    cx.fill();
  }
  if ((!filled || s.strokeOn) && s.strokeWidth > 0) {
    cx.strokeStyle = paint(s.stroke, 'primary');
    cx.lineWidth = s.strokeWidth * k;
    cx.stroke();
  }
}
export function ShapeOverlay(props: { k: number; ax: number; ay: number }) {
  const drawings = () => {
    const here = (d: Draft) => d.file === tsxShown() && d.origin === tsxState().origin && !!d.bounds;
    const visible = shape.released().filter((d) => here(d) && playhead() >= d.start);
    const active = draft();
    if (active && here(active)) visible.push(active);
    return visible;
  };
  return (
    <If when={drawings().length > 0}>
      <Canvas
        class="absolute inset-0"
        style={{ pointerEvents: 'none' }}
        testID="shape-draft"
        draw={(cx, size) => {
          cx.clearRect(0, 0, size.width, size.height);
          for (const d of drawings()) {
            if (!d.bounds) continue;
            const b = d.bounds,
              k = props.k,
              x = b.x * k - props.ax,
              y = b.y * k - props.ay,
              rx = (b.w * k) / 2,
              ry = (b.h * k) / 2;
            cx.beginPath();
            if (d.tag === 'Rect') cx.rect(x - rx, y - ry, rx * 2, ry * 2);
            else if (d.tag === 'Ellipse') cx.ellipse(x, y, rx, ry, 0, 0, 2 * Math.PI);
            else {
              const count = d.tag === 'Star' ? 10 : 6;
              for (let i = 0; i < count; i++) {
                const a = (i * 2 * Math.PI) / count - Math.PI / 2,
                  r = d.tag === 'Star' && i % 2 ? rx / 2 : rx;
                const u = x + r * Math.cos(a),
                  v = y + r * Math.sin(a);
                if (i) cx.lineTo(u, v);
                else cx.moveTo(u, v);
              }
              cx.closePath();
            }
            paintDraft(cx, d.style, true, k);
          }
        }}
      />
    </If>
  );
}
