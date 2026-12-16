// What a click on the frame picks from a stage's `pick` answer, by what is picked now (core/pick-under.ts,
// docs/decisions/feedback.md#picking-on-the-frame): the canvas (preview.tsx), the hover outline (preview-stage.ts) and
// the phone's stage ask it.
import { untracked } from 'nsh';
import { clicked, entered } from '../../core/pick-under.ts';
import type { Region } from '../api';
import { selection } from '../store';
import { picksOf } from './feedback';
import { showHover } from './element-hover';
import type { Picked } from './geometry-queries';

/** The elements picked now, as a `pick` names them for the stage to say what holds each (core/pick-under.ts). */
export const pickedNow = () => picksOf(untracked(selection)).map((p) => p.layer);

/** What a click on the frame picks of a `pick`'s answer (core/pick-under.ts `clicked`): with `deep` (Ctrl/⌘) the element
 * drawn there, otherwise the outermost group holding it, or the one at the level of what is picked. The DOM stage, which
 * says nothing of groups, gives its topmost. */
export function clickTarget(r: Picked, deep = false): { layer: string; box: Region } | null {
  const now = pickedNow();
  const id = r.under
    ? clicked(
        r.under,
        now.map((p) => ({ id: p, within: r.within?.[p] ?? [] })),
        deep,
      )
    : r.layers[0]?.layer;
  return r.layers.find((l) => l.layer === id) ?? null;
}

/** What a double click on the frame picks: one level in from what is picked under the pointer; null when there is no
 * level further in (core/pick-under.ts `entered`). */
export function enterTarget(r: Picked): { layer: string; box: Region } | null {
  const id = r.under && entered(r.under, pickedNow());
  return (id && r.layers.find((l) => l.layer === id)) || null;
}

/** A hover's answer: the pointer outlines what a click there would pick, and 选择图层 lists the stack under it. */
export const hoverPick = (seq: number | undefined, r: Picked) => showHover(seq, clickTarget(r), { scene: r.scene, layers: r.layers });
