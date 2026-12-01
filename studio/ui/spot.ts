// Where the Studio's controls are, by their testID, so the guide can point at one and press it: the same press a
// person's click makes, so what follows on screen is the real thing. Buttons register themselves; a view that is not a
// button (the stage, the composer) takes `ref={spot('…')}`.
import { cleanup, type ViewRef } from 'nsh';

export type Spot = { ref: ViewRef; press?: () => void };
export const spots = new Map<string, Spot>();

/** A ref that files the view under `id` while it is mounted; `press` reads the control's current action. */
export function spot(id: string | undefined, press?: () => (() => void) | undefined) {
  if (!id) return undefined;
  let mine: Spot | undefined;
  cleanup(() => {
    if (mine && spots.get(id) === mine) spots.delete(id);
  });
  return (ref: ViewRef) => {
    mine = { ref, press: press && (() => press()?.()) };
    spots.set(id, mine);
  };
}
