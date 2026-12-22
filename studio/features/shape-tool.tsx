import { Canvas, token } from 'nsh';
import type { PenStyle } from '../../core/pen.ts';
import { shapeEdit, type ShapeDraft } from './shape-gesture';
import { overlay } from './held-stage';
import { composition, playhead } from '../store';
import type { Point } from '../ui/spot';
import { colorOf } from './choices';
import { DRAG_SLOP } from './double-press';
import { shapeTag } from './shape-menu';
import { tsxShown } from './stage-page';
import { editTsx, tsxOpen, tsxState } from './tsx-open';

type Draft = ShapeDraft & { style: PenStyle };
const shape = overlay<Draft>('shape', addShape);
const draft = shape.draft;
export function cancelShape() {
  const held = !!draft();
  shape.cancel();
  return held;
}
export function shapePress(e: Point, k: number, style: PenStyle) {
  shape.hold({ style, file: tsxShown()!, tag: shapeTag(), start: Math.max(0, playhead()), x: e.locationX / k, y: e.locationY / k, bounds: null });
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
  const { flight, queue } = tsxState();
  const reserved = [flight, ...queue].flatMap((e) => (e && 'edit' in e && e.edit.edit === 'add' ? [e.edit.node.id] : []));
  const edit = shapeEdit(d, tsxShown(), tsxOpen()?.tree, d.style, reserved);
  return edit ? editTsx(edit) : false;
}
export function ShapeOverlay(props: { k: number; ax: number; ay: number }) {
  const drawings = () => {
    const visible = shape.released().filter((d) => d.file === tsxShown() && d.bounds && playhead() >= d.start);
    const active = draft();
    if (active?.file === tsxShown() && active?.bounds) visible.push(active);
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
            const s = d.style;
            const paint = (v: string, fallback: 'primary' | 'primary-container') => {
              const css = colorOf(v, composition());
              return css === 'transparent' && v.startsWith('{') ? (token(fallback) as string) : css;
            };
            if (s.fillOn) {
              cx.fillStyle = paint(s.fill, 'primary-container');
              cx.fill();
            }
            if (s.strokeOn && s.strokeWidth > 0) {
              cx.strokeStyle = paint(s.stroke, 'primary');
              cx.lineWidth = s.strokeWidth * k;
              cx.stroke();
            }
          }
        }}
      />
    </If>
  );
}
