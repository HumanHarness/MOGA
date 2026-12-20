import { Canvas, token } from 'nsh';
import { shapeAttrs, shapeBounds, type PenStyle, type ShapeBounds } from '../../core/pen.ts';
import { newId } from './graph-gesture';
import { scoped } from '../scope';
import { composition, playhead } from '../store';
import type { Point } from '../ui/spot';
import { colorOf } from './choices';
import { DRAG_SLOP } from './double-press';
import { shapeTag, type Shape } from './shape-menu';
import { tsxShown } from './stage-page';
import { editTsx, tsxOpen } from './tsx-open';

type Draft = { file: string; tag: Shape; start: number; x: number; y: number; bounds: ShapeBounds | null };
const draft = scoped<Draft | null>(null);
export function cancelShape() {
  const held = !!draft();
  draft.set(null);
  return held;
}
export function shapePress(e: Point, k: number) {
  draft.set({ file: tsxShown()!, tag: shapeTag(), start: Math.max(0, playhead()), x: e.locationX / k, y: e.locationY / k, bounds: null });
  return true;
}
export function shapeMove(e: Point, k: number) {
  const d = draft();
  if (!d) return false;
  const bounds = shapeBounds(d.tag, [d.x, d.y], [e.locationX / k, e.locationY / k], k, DRAG_SLOP, e.modifiers);
  draft.set({ ...d, bounds });
  return true;
}
export function shapeRelease(style: PenStyle) {
  const d = draft();
  if (!d) return false;
  cancelShape();
  const root = tsxOpen()?.tree.root[0];
  if (!root || !d.bounds || d.file !== tsxShown()) return true;
  const tag = d.tag;
  const id = newId(
    tag,
    root.children.map((c) => c.id),
  );
  const attrs = shapeAttrs(tag, d.bounds, d.start, style);
  void editTsx({ layer: null, edit: { edit: 'add', node: { tag, id, attrs } } });
  return true;
}
export function ShapeOverlay(props: { k: number; ax: number; ay: number; style: PenStyle }) {
  return (
    <If when={draft()?.file === tsxShown() && !!draft()?.bounds}>
      <Canvas
        class="absolute inset-0"
        style={{ pointerEvents: 'none' }}
        testID="shape-draft"
        draw={(cx, size) => {
          cx.clearRect(0, 0, size.width, size.height);
          const d = draft();
          if (!d?.bounds) return;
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
          const s = props.style;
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
        }}
      />
    </If>
  );
}
