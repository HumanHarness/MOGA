// How a drag on the preview circles what to pick: a box (the marquee) or freehand (the lasso), for elements whose
// shape a box cannot follow. Either way the stage takes what it touches, but not what covers all of it (runtime/region.ts).
// The hand picks nothing: a drag moves the canvas, as Space held does (preview-zoom.tsx); it is not kept across launches,
// so the Studio never opens with a canvas that will not pick.
import { Canvas, signal, Storage, token } from 'nsh';
import { t as tr } from 'nsh/i18n';
import type { Region } from '../api';
import { scoped } from '../scope';
import { Segmented } from '../ui/tabs';

export type CameraToolName = 'select' | 'orbit' | 'pan' | 'dolly';
export const cameraTool = scoped<CameraToolName | 'pen' | 'shape'>('select');
export type PickToolName = 'box' | 'lasso' | 'hand';
export const pickTool = signal<PickToolName>('box');
let dragTool: 'box' | 'lasso' = 'box';
void Storage.getItem('moga.pickTool').then((v) => {
  if (v !== 'box' && v !== 'lasso') return;
  dragTool = v;
  if (pickTool() !== 'hand') pickTool.set(v);
});
export const leaveHand = () => {
  if (pickTool() === 'hand') pickTool.set(dragTool);
};
export const setPickTool = (v: PickToolName) => {
  pickTool.set(v);
  if (v !== 'hand') {
    dragTool = v;
    void Storage.setItem('moga.pickTool', v);
  }
};

/** The lasso's edge, as thick as the marquee's; while drawing, the least step between two points kept. */
const LASSO_EDGE = 2;
export const LASSO_STEP = 3;

/** The box around a freehand outline. */
export const outlineBox = (p: [number, number][]): Region => {
  const xs = p.map((q) => q[0]),
    ys = p.map((q) => q[1]);
  const x = Math.min(...xs),
    y = Math.min(...ys);
  return { x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y };
};

/** A freehand region over the frame (frame pixels), closed back to its first point: a solid edge in the annotation red
 * and nothing inside, so the colours in it are seen as they are, as the marquee does. */
export function Outline(props: { points: [number, number][]; testID: string }) {
  return (
    <Canvas
      class="absolute inset-0"
      style={{ pointerEvents: 'none' }}
      testID={props.testID}
      draw={(cx, size) => {
        const p = props.points;
        cx.clearRect(0, 0, size.width, size.height);
        if (p.length < 2) return;
        cx.beginPath();
        cx.moveTo(p[0]![0], p[0]![1]);
        for (const [x, y] of p.slice(1)) cx.lineTo(x, y);
        cx.closePath();
        cx.strokeStyle = token('annotation') as string;
        cx.lineWidth = LASSO_EDGE;
        cx.lineJoin = 'round';
        cx.stroke();
      }}
    />
  );
}

/** The two tools, in the preview's header (or its tools menu, in words): kept across launches. */
export function PickTool(props: { words?: boolean }) {
  return (
    <Segmented
      value={pickTool()}
      items={[
        { value: 'box', label: tr('preview.tool_box'), icon: props.words ? undefined : 'square-dashed' },
        { value: 'lasso', label: tr('preview.tool_lasso'), icon: props.words ? undefined : 'lasso' },
      ]}
      onChange={setPickTool}
      testID="pick-tool"
    />
  );
}
