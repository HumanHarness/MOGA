// Where the picked elements are drawn on the frame shown, as the stage says after every frame: what it follows, and
// its answers under the names the elements were picked by (preview-stage.ts asks and hands the answers here).
import { untracked } from 'nsh';
import type { Region } from '../api';
import type { PreviewBox, Quad } from '../../core/preview-boxes.ts';
import { selection, type ElementPick } from '../store';
import { scoped } from '../scope';
import { picksOf } from './feedback';
import { othersPicks } from './presence';
import { landedPicks } from './presence-changed';
import { litPicks } from './feedback-lit';
import { saidPicks } from './said-now';

/** Where each picked element is drawn on the frame shown, as the stage says after every frame: the outlines follow
 * them as the playhead moves, and one not on screen has none. `key` names the picks it answers for. Both engine stages send the box as drawn
 * (`frame`), including split text units. Older web stages sent only the units. */
export type FollowedBox = { scene: string; layer: string; box: Region; frame?: PreviewBox; units?: Quad[] };
export const followed = scoped<{ key: string; boxes: FollowedBox[]; load?: number; viewpoint?: number } | null>(null);
export const picksKey = (picks: ElementPick[]) => picks.map((k) => `${k.scene}/${k.layer}`).join('|');
/** What the stage follows: this window's picks, then others' picks and changes (presence.tsx), lit feedback
 * and what the comments shown on the frame are about, each once. */
export const followList = (): ElementPick[] => {
  const mine = picksOf(selection());
  const more = [...othersPicks(), ...landedPicks(), ...litPicks(), ...saidPicks()];
  return [...mine, ...more.filter((o, i) => !mine.some((m) => m.layer === o.layer) && more.findIndex((x) => x.layer === o.layer) === i)];
};
/** The id the stage draws an element under. The timeline names an element inside groups by its path of ids under the
 * composition (`intro/intro-look/headline`, core/tsx-attr.ts findElement); the engines name it by its own id. */
export const drawnId = (layer: string) => layer.slice(layer.lastIndexOf('/') + 1);
/** The stage's boxes, under the names they were asked for: a nested element picked on the timeline keeps its path. */
export function onBoxes(boxes: FollowedBox[], load?: number, viewpoint?: number) {
  const picks = untracked(followList);
  const named = boxes.flatMap((b) => {
    const asked = picks.filter((p) => drawnId(p.layer) === b.layer);
    return asked.length ? asked.map((p) => ({ ...b, layer: p.layer })) : [b];
  });
  // the load they were drawn after (preview-stage.ts): an arrow drawn from a load since replaced is not taken (#2000);
  // and the viewpoint they were measured from (#1769): none from another is taken either
  followed.set({ key: picksKey(picks), boxes: named, ...(load !== undefined ? { load } : {}), ...(viewpoint !== undefined ? { viewpoint } : {}) });
}
