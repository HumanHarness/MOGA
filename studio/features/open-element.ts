// An element opened from somewhere else than the preview (a row of the palette, a chip in the conversation): its
// composition in a preview tab (added when it is not one), the preview shown, then, once that composition's timeline is
// in, the element picked as a click on it in the preview picks it, and the playhead taken into its stretch (or, for a
// composition opened alone, to the moment asked for).
import { untracked } from 'nsh';
import { composition, openTab, playhead, timeline } from '../store';
import { openSide, PREVIEW } from '../panels';
import { scoped, scopeEffect } from '../scope';
import { pickLayer, seek } from './feedback';

/** How far into an element's stretch the playhead lands: at its very start it is often still coming in (behind a
 * transition, or not drawn yet), so the outline would sit on what was there before. */
const LAND_S = 0.5;

export type Opened = {
  composition: string;
  /** Its id (or its name, as an operation may name it); none opens the composition alone, at `t` when given. */
  id?: string;
  /** A moment to show (seconds on the composition's clock), for a composition opened alone. */
  t?: number;
  /** The nested composition it is in, when it is in one. */
  in?: string;
  /** 'always': the playhead goes into its stretch; 'outside': only when it is not already there. */
  seek?: 'always' | 'outside';
  /** Once it is picked. */
  done?: () => void;
};

/** An element chosen in a composition whose timeline is still on its way: picked once it is in. */
const pending = scoped<Opened | null>(null);

export function openElement(el: Opened) {
  pending.set(el);
  openTab({ kind: 'composition', name: el.composition });
  openSide(PREVIEW);
}

scopeEffect(() => {
  const el = pending();
  const tl = timeline();
  if (!el || !tl || composition() !== el.composition || tl.composition !== el.composition) return;
  untracked(() => {
    pending.set(null);
    if (el.id === undefined) {
      if (el.t !== undefined) seek(Math.min(el.t, tl.duration));
      return el.done?.();
    }
    const parts = tl.tracks.flatMap((t) => t.parts).filter((x) => x.layer === el.id || x.name === el.id);
    const part = parts.find((x) => !el.in || x.scene === el.in) ?? parts[0];
    if (!part) return;
    const t = playhead();
    if (el.seek !== 'outside' || t < part.start || t >= part.end) seek(part.start + Math.min(LAND_S, (part.end - part.start) / 2));
    pickLayer(part.scene, part.layer);
    el.done?.();
  });
});
