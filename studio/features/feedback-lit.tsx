// What the feedback pointed at is about, lit at once wherever it shows: its elements and its circled
// region on the frame, its clips and
// keyframes on the timeline, and its stretch on the ruler, each by a deeper fill, never an outline
// (docs/decisions/feedback.md#feedback-bar). The feedback bar (playbar-ticks.tsx) and its card's chips set it.
import { View } from 'nsh';
import { scoped } from '../scope';
import { idOfPath } from '../../core/feedback-targets.ts';
import type { TargetNow } from '../../core/feedback-place.ts';
import type { Region } from '../api';
import { keyOf } from './key-pick';
import { partsOnFrame } from './said-spots';

/** Elements by their id in the composition they are in; circled regions in its pixels; keyframes by element id, value
 * and times on its own clock. */
export type Lit = {
  elements: ReadonlySet<string>;
  regions: Region[];
  keys: { element: string; value: string; at?: number[] }[];
  stretch: { t: number; to?: number } | null;
};
export const lit = scoped<Lit | null>(null);

/** What a piece of feedback lights: each target that is still there (a keyframes target lights its element too), else
 * the elements it names the old way, and its moment or stretch. */
export function litOf(it: { t: number; to?: number; targets?: TargetNow[]; names?: string[] }): Lit {
  const here = (it.targets ?? []).filter((x) => !x.gone).map((x) => x.target);
  const elements = new Set<string>(it.targets ? [] : (it.names ?? []));
  const keys: Lit['keys'] = [];
  const regions: Region[] = [];
  for (const g of here) {
    if ('region' in g) regions.push(g.region);
    else if ('element' in g) elements.add(idOfPath(g.element));
    else if ('node' in g) elements.add(idOfPath(g.node));
    else if ('keys' in g) {
      elements.add(idOfPath(g.keys));
      keys.push({ element: idOfPath(g.keys), value: g.value, ...(g.at ? { at: g.at } : {}) });
    }
  }
  return { elements, regions, keys, stretch: { t: it.t, ...(it.to !== undefined && it.to > it.t ? { to: it.to } : {}) } };
}

/** Whether the keyframe `id` (key-pick.ts) is one the feedback pointed at is about: its value as a whole, or at its time. */
export function keyLit(l: Lit | null, id: string, fps: number): boolean {
  if (!l?.keys.length) return false;
  const k = keyOf(id);
  return l.keys.some((g) => g.element === k.element && g.value === k.name && (!g.at || g.at.some((a) => Math.abs(a - k.frame / fps) < 0.5 / fps)));
}

/** What the feedback pointed at is about on the frame: its circled regions, else its elements where the stage draws
 * them now, each filled, deeper than a hover. */
export function LitOnStage(props: { boxes: { layer: string; box: Region }[] | null; k: number }) {
  const shown = () => partsOnFrame(lit() ?? { regions: [], elements: new Set() }, props.boxes ?? []);
  const fill = (r: Region, testID: string) => (
    <View
      class="absolute rounded-(--radius-xs) bg-primary/30"
      style={{ left: r.x * props.k, top: r.y * props.k, width: r.w * props.k, height: r.h * props.k, pointerEvents: 'none' }}
      testID={testID}
    />
  );
  return (
    <>
      {shown().regions.map((r) => fill(r, 'lit-region'))}
      {shown().boxes.map((b) => fill(b.box, `lit-box-${b.layer}`))}
    </>
  );
}

/** The elements lit, for the stage to say where it draws them (preview-stage.ts followList). */
export const litPicks = () => [...(lit()?.elements ?? [])].map((layer) => ({ scene: '', layer }));
