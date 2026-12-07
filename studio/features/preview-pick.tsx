// How a drag on the preview circles what to pick: a box (the marquee) or freehand (the lasso), for elements whose
// shape a box cannot follow. Either way the stage takes what it touches, but not what covers all of it (runtime/region.ts).
import { Canvas, signal, Storage, token, untracked } from 'nsh';
import { t as tr } from 'nsh/i18n';
import type { Region } from '../api';
import { Segmented } from '../ui/tabs';
import { layerFocus } from './layer-focus';
import type { Picked } from './preview-stage';
import { timeline } from '../store';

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

/**
 * What a double click at a point opens: as in Figma, one level into the composition this tab shows. An element in a
 * composition nested in it opens that composition (the next double click, in its tab, goes on into it); one of its own
 * opens alone in a tab, or as what it shows (an asset, a composition it names). The stage lists everything under the
 * point topmost first, the compositions holding it after it, so the first one this tab's timeline knows is the element
 * of this composition there (inside a composition another names, that composition's element).
 */
export function opensAt(r: Picked): { scene: string; layer: string } | null {
  const tl = untracked(timeline);
  if (!r.layers.length) return null;
  if (!tl) return { scene: r.scene, layer: r.layers[0]!.layer };
  for (const { layer } of r.layers) {
    const part = tl.tracks.flatMap((t) => t.parts).find((p) => p.layer === layer);
    if (!part) continue;
    // in a layer's tab there is no going further in: its element opens as it always did
    if (part.scene && part.scene !== layer && !untracked(layerFocus)) return { scene: '', layer: part.scene };
    return { scene: part.scene, layer };
  }
  return { scene: r.scene, layer: r.layers[0]!.layer };
}
