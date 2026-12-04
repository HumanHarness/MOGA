// How a click on the preview picks (anew, or added to what is picked), and how a drag on it circles what to pick: a
// box (the marquee) or freehand (the lasso), for elements whose shape a box cannot follow. Either way the stage takes what it touches, but not what covers all of it (runtime/region.ts).
import { Canvas, signal, Storage, token } from 'nsh';
import { t as tr } from 'nsh/i18n';
import type { Region } from '../api';
import { Segmented } from '../ui/tabs';
import { DOUBLE_MS, pickMode, setPickMode } from './feedback';

export type PickToolName = 'box' | 'lasso';
export const pickTool = signal<PickToolName>('box');
void Storage.getItem('moga.pickTool').then((v) => (v === 'box' || v === 'lasso') && pickTool.set(v));
export const setPickTool = (v: PickToolName) => {
  pickTool.set(v);
  void Storage.setItem('moga.pickTool', v);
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

/** A freehand region over the frame (frame pixels), closed back to its first point: a clear fill and a solid edge, so it
 * reads over any frame, light or dark, as the marquee does. */
export function Outline(props: { points: [number, number][]; fill: number; testID: string }) {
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
        cx.fillStyle = token('primary') as string;
        cx.globalAlpha = props.fill;
        cx.fill();
        cx.globalAlpha = 1;
        cx.strokeStyle = token('primary') as string;
        cx.lineWidth = LASSO_EDGE;
        cx.lineJoin = 'round';
        cx.stroke();
      }}
    />
  );
}

/** The two tools, by the play bar: kept across launches. */
export function PickTool() {
  return (
    <Segmented
      value={pickTool()}
      items={[
        { value: 'box', label: tr('preview.tool_box'), icon: 'square-dashed' },
        { value: 'lasso', label: tr('preview.tool_lasso'), icon: 'lasso' },
      ]}
      onChange={setPickTool}
      testID="pick-tool"
    />
  );
}

/** How a click picks on the preview: anew (the default) or added to what is picked (feedback.ts). Kept across launches. */
export function PickMode() {
  return (
    <Segmented
      value={pickMode()}
      items={[
        { value: 'replace', label: tr('timeline.pick_replace'), icon: 'mouse-pointer-click' },
        { value: 'add', label: tr('timeline.pick_add'), icon: 'check-check' },
      ]}
      onChange={setPickMode}
      testID="pick-mode"
    />
  );
}

/** A double click on the frame is two presses close in time and in place: a second click elsewhere, or a moment later,
 * is a click of its own (it picks, or lets go of the one element picked). */
let lastPress = { x: 0, y: 0, at: 0 };
export function double(p: { x: number; y: number }) {
  const now = Date.now();
  const twice = now - lastPress.at < DOUBLE_MS && Math.hypot(p.x - lastPress.x, p.y - lastPress.y) < 6;
  lastPress = twice ? { x: 0, y: 0, at: 0 } : { ...p, at: now };
  return twice;
}
