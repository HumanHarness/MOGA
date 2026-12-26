// What a change did to an element, in a line, and the clock its times are shown on.
import type { Unit } from '../api';

/** A change that moved in time, with both sides to line up. */
export const moved = (u: Unit | null) => !!u && (u.change === 'retimed' || u.change === 'both') && !!u.before && !!u.after;
/** A time as 0:01.2. */
export const clock = (t: number) => {
  const m = Math.floor(t / 60);
  return `${m}:${(t - m * 60).toFixed(1).padStart(4, '0')}`;
};
