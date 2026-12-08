// The preview's frame, held back while a press is held: in WebKit (Safari, every browser on an iPad) the stage shares
// the UI's thread and a heavy frame holds it about a second, so a frame drawn at each step of a drag (the playhead, a
// panel's edge, anything) stopped the UI following the hand. The frame waits instead and is drawn once the press is let
// go, at the latest time only: a drag that moves on before then replaces it. Elsewhere the stage has its own thread and
// draws at once.
import { pressing } from '../background';
import { here, perScope, scoped } from '../scope';
import { sharedThread } from './preview-quality';

/** Whether the frame at the playhead is not drawn yet, owed until the press that moved it is let go. */
export const frameOwed = scoped(false);
const own = perScope(() => ({ timer: undefined as ReturnType<typeof setTimeout> | undefined }));
const holding = () => sharedThread && pressing();

/** Draws the frame at `t` (`draw`) now, or once the press held now is let go. */
export function drawWhenLetGo(t: number, draw: (t: number) => void) {
  const o = own();
  const w = here();
  clearTimeout(o.timer);
  const send = () =>
    w.run(() => {
      if (holding()) return void (o.timer = setTimeout(send, 100));
      frameOwed.set(false);
      draw(t);
    });
  if (!holding()) return send();
  frameOwed.set(true);
  o.timer = setTimeout(send, 100);
}
