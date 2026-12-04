// HyperFrames glue for @moga/player: a mounted component follows the composition's clock. HyperFrames seeks every
// frame, in preview and in a render, and announces it with the "hf-seek" event on window; the component draws that
// time, less the moment its clip starts, and the render waits for its fonts and pictures before it captures.
//
//   import { follow } from './moga/hyperframes.js';
//   follow(TitleCard.mount(document.querySelector('#title'), { preset, duration: 5 }), { start: 1 });
import type { Player } from './player.ts';

type Seek = CustomEvent<{ time: number; waitUntil?: (p: PromiseLike<unknown>) => void }>;

/** Draws the player at the composition's time from start (seconds) on. Returns a function that stops following. */
export function follow(player: Player, o: { start?: number } = {}): () => void {
  const start = o.start ?? 0;
  const at = (t: number) => player.seek(Math.max(0, t - start));
  const onSeek = (e: Event) => {
    const { time, waitUntil } = (e as Seek).detail;
    at(time);
    waitUntil?.(player.ready());
  };
  addEventListener('hf-seek', onSeek);
  // the time HyperFrames last sought, if it sought before this ran
  const w = globalThis as { __hfTypegpuTime?: number; __hfThreeTime?: number };
  at(w.__hfTypegpuTime ?? w.__hfThreeTime ?? 0);
  return () => removeEventListener('hf-seek', onSeek);
}
