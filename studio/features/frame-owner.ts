// The frame's gestures in each window (frame-gesture.ts, #1801): one arbiter per project window, so a tab switched in
// one window ends only what its own frame holds. An ender runs in the window that took the frame.
import { probe } from '../perf';
import { here, perScope, scopes } from '../scope';
import { frameGestures, type Ender, type Ending } from './frame-gesture';

export const frameOwner = perScope(() => frameGestures());
probe('gesture', () =>
  scopes().flatMap((w) => {
    const now = frameOwner(w).now();
    return now === 'idle' ? [] : [now];
  }),
);

/** An ender bound to the window taking the frame now. */
export function inThisWindow(end: Ender): Ender {
  const w = here();
  return (how: Ending) => void w.run(() => end(how));
}

/** Before another composition (or nothing) comes to the front of this window: what its frame holds is written where it
 * began (store.ts show). */
export const leaveFront = () => frameOwner().leave();
/** Escape: the gesture on the frame let go, writing nothing; whether there was one (shortcuts.ts). */
export const cancelGesture = () => frameOwner().cancel();
