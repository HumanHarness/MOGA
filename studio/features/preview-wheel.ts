// Two fingers sideways (or Shift + wheel) anywhere in the preview's body scrub as over the frame: the room around it,
// the play bar, a note open under it. The frame and a compare tab's frames hear their own wheel first (nsh gives the
// wheel to the nearest listener), with the up-and-down and Alt rules too; here only a sideways move counts
// (wheel-scrub.ts sidewaysScrub), so a mouse wheel up and down stays with what scrolls.
import { duration, playhead, playing, timeline } from '../store';
import { bind } from '../scope';
import { sidewaysScrub } from './wheel-scrub';

/** The body's wheel listener: `width` is the frame's width (a swipe across it is the whole film), `on` whether a
 * composition or asset is showing. */
export const aroundWheel = (width: () => number, on: () => boolean) =>
  bind((e: Parameters<typeof sidewaysScrub>[0]) => {
    if (!on()) return;
    const t = sidewaysScrub(e, playhead(), duration(), width(), timeline()?.fps ?? 30);
    if (t === null) return;
    playing.set(false);
    playhead.set(t);
  });
