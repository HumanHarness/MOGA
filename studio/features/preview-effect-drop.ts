// An effect card carried from the palette and let go over the preview (VeReach, 2026-12-20): it goes on what is drawn
// under the hand, as a click there would land (core/pick-under.ts `landed`): of the elements holding that, innermost
// first, the first that takes the card (a layer for a picture effect, a video for a sound effect), so a card let go on
// a title's glyphs goes on the title's layer, not on the whole group. Nothing there that takes it: the drop names what
// is there (a picture or a video) and says it cannot take the effect, as the timeline's drop does.
import { effectLayerAt } from './tsx-pick';
import { tsxOpen } from './tsx-open';
import { effectDropAt, effectFits } from './palette-effects';
import { pickAt } from './preview-stage';
import { landed } from '../../core/pick-under.ts';

/** The ids under the point, innermost first, as the stage answers them. */
export async function underAt(x: number, y: number): Promise<string[]> {
  const r = await pickAt(x, y);
  return (r?.under && landed(r.under)?.ids) || (r?.layers ?? []).map((l) => l.layer);
}

/** The preview's frame as a place to drop a card: `toFrame` turns the canvas's points into the frame's pixels; `over`
 * outlines what is under the hand as the pointer's hover does, which is what the card would go on (effect-drop-cue.tsx),
 * and `away` ends that when the card is carried off or let go. */
export function frameEffectDrop(toFrame: (x: number, y: number) => { x: number; y: number }, over: (x: number, y: number) => void, away: () => void) {
  let effect = '';
  const drop = effectDropAt(
    'preview',
    async (x, y) => {
      const p = toFrame(x, y);
      return effectLayerAt(tsxOpen()?.tree, await underAt(p.x, p.y), (el) => effectFits(effect, el));
    },
    { over },
  );
  return {
    ...drop,
    onDragLeave: () => {
      drop.onDragLeave();
      away();
    },
    onDrop: (e: Parameters<typeof drop.onDrop>[0]) => {
      drop.onDrop(e);
      away();
    },
    // the card's effect, to find what takes it under the hand
    canDrop: (v: unknown) => ((effect = (v as { effect?: string })?.effect ?? ''), drop.canDrop(v)),
  };
}
