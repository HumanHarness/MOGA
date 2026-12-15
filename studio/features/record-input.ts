import { musicOf } from '../../core/tool-sources.ts';
import { lifecycle } from 'nsh';

import type { PadTarget } from '../../core/tool-panel.ts';
import { here } from '../scope';
import { playing, playhead } from '../store';
import { ready, st } from './preview-stage';
import { tsxOpen } from './tsx-open';
import { monitorMusic } from './record-music';

// Drive capture and audition from the same clock. A stall records no extra motion.
export function recordInput(
  at: PadTarget,
  limit: number,
  valid: () => boolean,
  progress: (ms: number, last: boolean) => void,
  done: () => void,
  cancel: () => void,
  failed: () => void,
) {
  const file = tsxOpen(),
    own = st(),
    w = here();
  if (!file || !ready() || playing() || own.record) return;

  const music = monitorMusic(file.tree, at.start, at.start + limit / 1000, failed, at.sources ? musicOf(at.sources)?.element : undefined);
  // A test window may start inactive. Cancel on loss of activity, or whenever hidden.
  let active = lifecycle() === 'active';
  let ms = 0;
  const check = setInterval(
    () =>
      w.run(() => {
        if (own.record !== tick) return;
        const state = lifecycle();
        if (state === 'active') active = true;
        if (state === 'background' || (active && state !== 'active') || !valid() || !ready()) cancel();
        else if (!playing()) finish();
      }),
    80,
  );
  function stop() {
    clearInterval(check);
    music?.stop();
    if (own.record !== tick) return;
    own.record = null;
    own.lastT = own.headT = -1;
    playing.set(false);
  }
  function finish() {
    stop();
    progress(ms, true);
    done();
  }
  function tick(t: number, ended: boolean) {
    const time = Math.round((t - at.start) * 1000);
    if (!valid() || time < ms) {
      cancel();
      return true;
    }
    ms = Math.min(time, limit);
    if (ended || ms >= limit) {
      finish();
      return true;
    }
    music?.tick(t);
    progress(ms, false);
    return false;
  }
  own.record = tick;
  playhead.set(at.start);
  playing.set(true);
  return { stop, finish };
}
