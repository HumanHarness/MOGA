// How a keyframe is drawn on the timeline's key rows and the preview's keyframe row, by how the value moves through it
// (docs/decisions/timeline.md §7.13), as After Effects draws its keyframes: a diamond where it moves at an even speed
// (linear), a rounded diamond where it eases (a speed curve, a named curve, a spring), a square where it holds, a circle
// where it is smoothed through (auto). The curve into a keyframe is its own `ease`; a first keyframe shows the curve out
// of it, which is the next one's.

export type KeyShape = 'linear' | 'eased' | 'hold' | 'smooth';

/** What an ease looks like on its keyframe; null when there is none (a first keyframe's own). */
export function easeShape(ease: unknown): KeyShape | null {
  if (ease === undefined || ease === null) return null;
  if (ease === 'hold' || (typeof ease === 'object' && 'hold' in (ease as object))) return 'hold';
  if (ease === 'smooth' || ease === 'auto') return 'smooth';
  if (ease === 'linear' || (typeof ease === 'object' && !Array.isArray(ease) && 'linear' in (ease as object))) return 'linear';
  if (Array.isArray(ease) && ease.length === 4 && ease[0] === ease[1] && ease[2] === ease[3]) return 'linear';
  return 'eased';
}

/** The shape of keyframe i of a value: the curve into it, else (the first) the curve out of it; a lone one is a diamond. */
export function keyShape(stops: readonly { ease?: unknown }[], i: number): KeyShape {
  return (i > 0 ? easeShape(stops[i]?.ease) : null) ?? easeShape(stops[i + 1]?.ease) ?? 'linear';
}
