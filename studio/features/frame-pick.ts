// What a click on the frame picks from a stage's `pick` answer, by what is picked now (core/pick-under.ts,
// docs/decisions/feedback.md#picking-on-the-frame): the canvas (preview.tsx), the hover outline (preview-stage.ts) and
// the phone's stage ask it.
import { untracked } from 'nsh';
import { clicked, entered } from '../../core/pick-under.ts';
import { playhead, selection } from '../store';
import { here } from '../scope';
import { picksOf } from './feedback';
import { partsPicked } from './tab-views';
import { showHover, showPage, type PagePick } from './element-hover';
import type { GeometryReply, Picked } from './geometry-queries';

/** The elements picked now, as a `pick` names them for the stage to say what holds each (core/pick-under.ts). */
export const pickedNow = () => {
  const s = untracked(selection);
  // a part of a page is picked at the level of its page: a click beside it stays inside the group holding them
  return partsPicked(s) ? s!.codeLayers! : picksOf(s).map((p) => p.layer);
};

/** What a click on the frame picks of a `pick`'s answer (core/pick-under.ts `clicked`): with `deep` (Ctrl/⌘) the element
 * drawn there, otherwise the outermost group holding it, or the one at the level of what is picked. The DOM stage, which
 * says nothing of groups, gives its topmost. */
export function clickTarget(r: Picked, deep = false): Picked['layers'][number] | null {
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
export function enterTarget(r: Picked): Picked['layers'][number] | null {
  const id = r.under && entered(r.under, pickedNow());
  return (id && r.layers.find((l) => l.layer === id)) || null;
}

/** What the pages say is in a place (preview-stage.ts `partsAt`). */
type Said = GeometryReply['parts'] | null;

/** The part of the page under a point, of its answer for that point: the one on top. */
export function partOf(scene: string, layer: string, t: number, said: Said): PagePick | null {
  const p = said?.[0];
  const [part, at] = [p?.inPage.parts[0], p?.at[0]];
  return p && part && at ? { scene, layer, t, inPage: { ...p.inPage, region: part.box, parts: [part], more: undefined }, at } : null;
}

/** A hover's answer: the pointer outlines what a click there would pick, and 选择图层 lists the stack under it. On a page
 * that is the part of it there, which the page is asked for (`ask`). */
export function hoverPick(seq: number | undefined, r: Picked, ask: (layer: string, at: { x: number; y: number }, t: number) => Promise<Said>) {
  const [target, stack] = [clickTarget(r), { scene: r.scene, layers: r.layers }];
  if (!target?.page) return showHover(seq, target, stack);
  const at = showPage(seq, target, stack);
  if (!at) return;
  const [w, t] = [here(), +untracked(playhead).toFixed(3)];
  void ask(target.layer, at, t).then((said) =>
    w.run(() => {
      const part = partOf(r.scene, target.layer, t, said);
      if (said) showHover(seq, { layer: target.layer, box: target.box, ...(part ? { part } : {}) });
    }),
  );
}
