// Encoded scales understood by bake callers and existing caches, including the older fitted sizes.
export const BAKE_SCALES: readonly number[] = [1, 0.75, 0.5, 0.375, 0.25, 0.125, 0.0625];

// Resolution choices for a live code layer's drawing buffers, independent of the displayed size and export.
export const PREVIEW_SCALES = { full: 1, half: 0.5, quarter: 0.25, eighth: 0.125, sixteenth: 0.0625 } as const;
export const previewScaleOf = (s: unknown): number => (Object.values(PREVIEW_SCALES).some((scale) => scale === s) ? (s as number) : 1);

/** `s` if it is one of BAKE_SCALES, else 1. */
export const bakeScaleOf = (s: unknown): number => (BAKE_SCALES.includes(s as number) ? (s as number) : 1);

/** Encoders need an even number of pixels on each side, including when a small composition is shown at 1/16. */
export function bakeSize(width: number, height: number, scale: number) {
  const even = (n: number) => Math.max(2, Math.round((n * scale) / 2) * 2);
  return { width: even(width), height: even(height) };
}
