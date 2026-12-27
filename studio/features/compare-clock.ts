// The comparison stages follow this shared clock. Each stage clamps its time to its own frame rate and length.
import { untracked } from 'nsh';
import { here } from '../scope';
import { duration, playhead, playing } from '../store';
import { loopSpan } from './compare';
import { grid, gridActive, gridMode } from './version-grid';

export function compareClock(looping: () => boolean) {
  // Switching independent playheads while playing also restarts this timer at the recalled position.
  if (grid() && gridMode() === 'solo') gridActive();
  let start = Date.now() - untracked(playhead) * 1000;
  // an element looked at in 反馈与历史 plays its own stretch over and over when it starts playing inside it
  const l0 = untracked(loopSpan);
  const looped = !!l0 && untracked(playhead) >= l0.from - 0.05 && untracked(playhead) <= l0.to + 0.05;
  const w = here();
  return setInterval(() => w.run(step), 1000 / 30);
  function step() {
    const d = duration();
    // no length yet: the composition's file and its two versions are still being read. It plays from here once they are
    if (d <= 0) return void (start = Date.now() - playhead() * 1000);
    const t = (Date.now() - start) / 1000;
    const l = looped ? loopSpan() : null;
    if (l && t >= l.to) {
      start = Date.now() - l.from * 1000;
      playhead.set(l.from);
    } else if (t >= d && looping()) {
      start = Date.now();
      playhead.set(0);
    } else if (t >= d) {
      playhead.set(Math.max(0, d - 1 / 30));
      playing.set(false);
    } else playhead.set(t);
  }
}
