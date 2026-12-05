// Two fingers sideways (or Shift + wheel) anywhere in the preview's body scrub as over the frame: the room around it,
// the play bar, a note open under it. The frame and a compare tab's frames hear their own wheel first (nsh gives the
// wheel to the nearest listener), with the up-and-down and Alt rules too; here only a sideways move counts
// (wheel-scrub.ts sidewaysScrub), so a mouse wheel up and down stays with what scrolls. A Marketplace item playing in
// the preview (market-player.tsx) moves its own clock by the same rules: `aroundWheel` on its body, `frameWheel` on
// its frame.
import { bind } from '../scope';
import { sidewaysScrub, wheelScrub } from './wheel-scrub';
import { previewTime, type TimeSource } from './time-source';

type WheelEvent = Parameters<typeof sidewaysScrub>[0];

const scrubWith = (rule: typeof wheelScrub, width: () => number, on: () => boolean, time: TimeSource) =>
  bind((e: WheelEvent) => {
    if (!on()) return;
    const t = rule(e, time.at(), time.length(), width(), time.fps());
    if (t === null) return;
    time.play(false);
    time.seek(t);
  });

/** The body's wheel listener: `width` is the frame's width (a swipe across it is the whole film), `on` whether a
 * composition or asset is showing, `time` what it moves (the preview's playhead unless said). */
export const aroundWheel = (width: () => number, on: () => boolean, time: TimeSource = previewTime) => scrubWith(sidewaysScrub, width, on, time);

/** Over the frame itself: the frame's rules (a mouse wheel up and down scrubs too, Alt steps a frame a notch). */
export const frameWheel = (width: () => number, on: () => boolean, time: TimeSource = previewTime) => scrubWith(wheelScrub, width, on, time);
