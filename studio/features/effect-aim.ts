// What a carried effect card would go on if let go now (VeReach, 2026-12-20: each place a card can go shows, while the
// card is over it, that it goes there or why it cannot): the card's effect, and the destination under the hand with
// what it names there. palette-effects.ts writes it from the destinations' events; effect-drop-cue.tsx draws it on
// the row, on the lane, beside the card, and the graph lights the wire it would go into (graph-drop.ts).
import { scoped } from '../scope';
import type { Wire } from './graph-model';

/** Where the hand is: a row of the tab column, a lane of the timeline, the preview's frame, or a layer's graph. */
export type AimSurface = 'row' | 'lane' | 'preview' | 'graph';

export type Aim = {
  /** The destination that set it: only its own leave clears it (a leave and the next enter come in either order). */
  by: object;
  surface: AimSurface;
  /** The layer or clip it would go on; null on the preview, where it is what the frame outlines under the hand. */
  id: string | null;
  /** On a lane: where the lane is down the lanes, in points. */
  lane?: { top: number; h: number };
  /** In a graph: the picture after which it goes into the chain (a lit wire's start); else at the chain's end. */
  after?: string;
  /** In a graph: the wire it would go into, lit there (graph-drop.ts dropWire). */
  wire?: Wire;
};

/** The effect of the card being carried; null when none is. */
export const carriedEffect = scoped<string | null>(null);
/** Where the carried card would go if let go now; null over nothing that takes it (the palette's backdrop). */
export const aim = scoped<Aim | null>(null);
