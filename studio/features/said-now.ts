// What was said about the moment on screen, for the frame to show it (notes-on-stage.tsx): what still waits, with the
// film paused on its moment or inside its stretch.
import { playhead, playing } from '../store';
import { scopedComputed } from '../scope';
import { litBy } from './said-look';
import { frameRate } from './frame-rate';
import { inTime, items, type Item } from './said';

export type SaidNow = { it: Item; about: ReturnType<typeof litBy> };
export const saidNow = scopedComputed((): SaidNow[] => {
  if (playing()) return [];
  const t = playhead();
  const near = 0.5 / frameRate();
  return items()
    .filter((it) => it.open && !it.untimed && inTime(it) && t > it.t - near && t < (it.to ?? it.t) + near)
    .map((it) => ({ it, about: litBy(it) }));
});

/** The elements they are about, for the stage to say where it draws them (stage-follow.ts followList). A comment with a
 * circled region is shown by the region. */
export const saidPicks = () => saidNow().flatMap(({ about }) => (about.regions.length ? [] : [...about.elements].map((layer) => ({ scene: '', layer }))));
