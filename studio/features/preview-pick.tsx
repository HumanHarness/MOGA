// How a drag on the preview circles what to pick: a box (the marquee) or freehand (the lasso), for elements whose shape
// a box cannot follow. Either way the stage takes what it touches, but not what covers all of it (runtime/region.ts).
// And what a click or a drag does to what is picked already: replace it (the default, as most editors do) or add to it.
import { Canvas, signal, Storage, token, View } from 'nsh';
import { t as tr } from 'nsh/i18n';
import type { Region } from '../api';
import { selection } from '../store';
import { Segmented } from '../ui/tabs';
import { pickLayer, picksOf, toggleLayer } from './feedback';

export type PickToolName = 'box' | 'lasso';
export const pickTool = signal<PickToolName>('box');
void Storage.getItem('moga.pickTool').then((v) => (v === 'box' || v === 'lasso') && pickTool.set(v));
export const setPickTool = (v: PickToolName) => {
  pickTool.set(v);
  void Storage.setItem('moga.pickTool', v);
};

export type PickModeName = 'replace' | 'add';
export const pickMode = signal<PickModeName>('replace');
void Storage.getItem('moga.pickMode').then((v) => (v === 'replace' || v === 'add') && pickMode.set(v));
export const setPickMode = (v: PickModeName) => {
  pickMode.set(v);
  void Storage.setItem('moga.pickMode', v);
};
/** Whether a click or a drag adds to what is picked: in add mode always, in replace mode with Shift held. */
export const adds = (shift?: boolean) => pickMode() === 'add' || !!shift;

/**
 * A click on an element, on the preview or the timeline. Clicked again, it is let go. Otherwise, adding, it joins what
 * is picked; replacing, it is picked alone and the rest let go.
 */
export function pressLayer(scene: string, layer: string, box?: Region, add = adds()) {
  const before = picksOf(selection());
  const picked = before.some((p) => p.scene === scene && p.layer === layer);
  if (add || picked) {
    if (!add && before.length > 1) return pickLayer(scene, layer, box);
    return picked && before.length === 1 ? selection.set(null) : toggleLayer(scene, layer, box);
  }
  pickLayer(scene, layer, box);
}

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

/** The two tools and the two modes, at the right end of the play bar: kept across launches. */
export function PickTool() {
  return (
    // Segmented sits at the top of its row: this column centres it on the play bar
    <View class="flex-row items-center gap-(--space-2)">
      <Segmented
        value={pickMode()}
        items={[
          { value: 'replace', label: tr('preview.mode_replace'), icon: 'mouse-pointer-2' },
          { value: 'add', label: tr('preview.mode_add'), icon: 'layers-plus' },
        ]}
        onChange={setPickMode}
        testID="pick-mode"
      />
      <Segmented
        value={pickTool()}
        items={[
          { value: 'box', label: tr('preview.tool_box'), icon: 'square-dashed' },
          { value: 'lasso', label: tr('preview.tool_lasso'), icon: 'lasso' },
        ]}
        onChange={setPickTool}
        testID="pick-tool"
      />
    </View>
  );
}
