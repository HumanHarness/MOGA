/**
 * What the timeline's lanes take when something is let go on them: library items and files (timeline-drop.ts), and an
 * effect card from the palette, which goes on the layer whose lane it is let go on (palette-effects.ts). Apart from
 * timeline-drop.ts, which the library imports, so that the palette's imports do not come round to the library again.
 */
import { cleanup, untracked, type ViewRef } from 'nsh';
import { here } from '../scope';
import { laneDrop, laneDropProps } from './timeline-drop';
import { effectDropAt } from './palette-effects';

// Each pane owns its drop target. An older pane can finish closing after its replacement mounts.
export function laneDropRef(at: NonNullable<ReturnType<typeof laneDrop>>['at']) {
  const target = laneDrop.of(here());
  cleanup(() => {
    if (untracked(target)?.at === at) target.set(null);
  });
  return (ref: ViewRef) => target.set({ ref, at });
}

/** The lanes window's props, for the row under a point (rowsUnder's rowAt). */
export const lanesTake = (rowAt: (y: number) => { line?: number; row?: string | null; top?: number; h?: number }) => ({
  ...laneDropProps(rowAt),
  ...effectDropAt('lane', (_x, y) => rowAt(y).row ?? null, {
    view: () => untracked(laneDrop)?.ref,
    // the lane under the hand, lit while the card is over it (effect-drop-cue.tsx)
    aimAt: (_x, y) => {
      const r = rowAt(y);
      return r.row ? { id: r.row, lane: { top: r.top ?? 0, h: r.h ?? 0 } } : null;
    },
  }),
});
