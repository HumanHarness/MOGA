// How a drag on the preview circles what to pick: a box (the marquee) or freehand (the lasso), for elements whose
// shape a box cannot follow. Either way the stage takes what it touches, but not what covers all of it (runtime/region.ts).
// The hand picks nothing: a drag moves the canvas, as Space held does (preview-zoom.tsx); it is not kept across launches,
// so the Studio never opens with a canvas that will not pick.
import { Canvas, computed, signal, Storage, token, View } from 'nsh';
import { t as tr } from 'nsh/i18n';
import { picks, type Outline as PathPoints } from '../../runtime/region.ts';
import { Edge } from '../ui/pick-box';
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

/** Only the moving marquee is tinted. A region kept for feedback leaves the picture unchanged. */
export function Marquee(props: { box: Region }) {
  return (
    <View
      class="absolute bg-primary/12"
      style={{ left: props.box.x, top: props.box.y, width: props.box.w, height: props.box.h, pointerEvents: 'none' }}
      testID="marquee"
    >
      <Edge at={{ x: 0, y: 0, w: props.box.w, h: props.box.h }} t={1} fill="bg-primary" />
    </View>
  );
}

/** Keep the start corner so a drag starting on a background leaves it alone. */
export function marqueePath(a: { x: number; y: number }, z: { x: number; y: number }): PathPoints {
  return [
    [a.x, a.y],
    [z.x, a.y],
    [z.x, z.y],
    [a.x, z.y],
  ];
}

export const framePath = (points: PathPoints, k: number): PathPoints => points.map(([x, y]) => [+(x / k).toFixed(1), +(y / k).toFixed(1)]);

/** The stage is paused for the drag. Use one snapshot for all pointer moves and the stage's own touch rule. */
export function MarqueeHits(props: { box: Region; path: PathPoints; k: number; elements: { element: string; box: Region }[] }) {
  const hits = computed(() => {
    const k = props.k;
    if (!(k > 0)) return [];
    const b = props.box;
    const r = { x: b.x / k, y: b.y / k, w: b.w / k, h: b.h / k };
    const path = framePath(props.path, k);
    return props.elements
      .filter(({ box }) => picks(box, r, path))
      .map(({ element, box }) => ({
        element,
        at: { x: box.x * k, y: box.y * k, w: box.w * k, h: box.h * k },
      }));
  });
  return (
    <>
      {hits().map((h) => (
        <Edge at={h.at} t={1.5} fill="bg-primary" testID={`marquee-hit-${h.element}`} />
      ))}
    </>
  );
}

/** The lasso's edge, as thick as the marquee's; while drawing, the least step between two points kept. */
const LASSO_EDGE = 1;
export const LASSO_STEP = 3;

/** The box around a freehand outline. */
export const outlineBox = (p: [number, number][]): Region => {
  const xs = p.map((q) => q[0]),
    ys = p.map((q) => q[1]);
  const x = Math.min(...xs),
    y = Math.min(...ys);
  return { x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y };
};

/** A freehand region over the frame (frame pixels), closed back to its first point: a solid edge in the theme colour
 * and nothing inside, so the colours in it are seen as they are. */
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
        cx.strokeStyle = token('primary') as string;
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
