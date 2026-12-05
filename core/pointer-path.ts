// A pointer path (Layer.path): the pointer rests at each stop until it is time to go to the next, then glides there
// on an ease-in-out curve (slow, fast, slow) and arrives at the stop's time, as a person moves a mouse to a control.
// A longer move takes a little longer (PATH_MIN to PATH_MAX seconds), but never more than 80 % of the gap between stops.
const PATH_MIN = 0.4,
  PATH_MAX = 0.8,
  PATH_PX_PER_S = 2400;
const inOutCubic = (u: number) => (u < 0.5 ? 4 * u * u * u : 1 - (-2 * u + 2) ** 3 / 2);
export function pathAt(path: { at: number; x: number; y: number }[], t: number): { x: number; y: number } {
  if (t <= path[0].at) return { x: path[0].x, y: path[0].y };
  for (let k = 1; k < path.length; k++) {
    const a = path[k - 1],
      b = path[k];
    if (t >= b.at) continue;
    const dist = Math.hypot(b.x - a.x, b.y - a.y);
    const dur = Math.min(Math.max(PATH_MIN, Math.min(PATH_MAX, 0.3 + dist / PATH_PX_PER_S)), (b.at - a.at) * 0.8);
    const u = dur <= 0 ? 1 : Math.max(0, (t - (b.at - dur)) / dur);
    const e = inOutCubic(Math.min(1, u));
    return { x: a.x + (b.x - a.x) * e, y: a.y + (b.y - a.y) * e };
  }
  const last = path[path.length - 1];
  return { x: last.x, y: last.y };
}
