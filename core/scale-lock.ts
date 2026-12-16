// Scale as the value panel shows it (docs/decisions/camera.md#scale-z): each axis a percentage of the element's own
// size, `scale` times that axis's stretch (`scaleX`, `scaleY`, `scaleZ`), and a proportion lock that is the panel's
// alone, never written. Locked, an axis edited changes `scale`, so every axis keeps its proportion to the others;
// unlocked, it changes that axis's stretch. Each value keeps its own keyframes either way. Pure.

export type Axis = 'x' | 'y' | 'z';
/** The values scale is made of, at the moment shown (1 where one is not written). */
export type Scales = {
  scale: number;
  scaleX: number;
  scaleY: number;
  scaleZ: number;
};

export const SCALE_ATTRS = ['scale', 'scaleX', 'scaleY', 'scaleZ'] as const;
const STRETCH = { x: 'scaleX', y: 'scaleY', z: 'scaleZ' } as const;

/** An axis's percentage of the element's own size. */
export const percentOf = (s: Scales, axis: Axis) => s.scale * s[STRETCH[axis]] * 100;

/** What an axis typed or dragged to `percent` writes: `scale` when locked, else that axis's stretch. Null when it
 * cannot be worked out (a scale or stretch of 0 has no proportion to keep). */
export function scaleEdit(s: Scales, axis: Axis, percent: number, locked: boolean): { attr: (typeof SCALE_ATTRS)[number]; value: number } | null {
  const stretch = s[STRETCH[axis]];
  if (locked) return stretch ? { attr: 'scale', value: percent / 100 / stretch } : null;
  return s.scale ? { attr: STRETCH[axis], value: percent / 100 / s.scale } : null;
}
