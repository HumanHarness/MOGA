// The preview's resolution choices, as shares of the composition's own size (studio/features/preview-quality.ts).
export const PREVIEW_SCALES = { full: 1, half: 0.5, quarter: 0.25, eighth: 0.125, sixteenth: 0.0625 } as const;
export const previewScaleOf = (s: unknown): number => (Object.values(PREVIEW_SCALES).some((scale) => scale === s) ? (s as number) : 1);

/** Encoders need an even number of pixels on each side, including when a small composition is shown at 1/16. */
export function bakeSize(width: number, height: number, scale: number) {
  const even = (n: number) => Math.max(2, Math.round((n * scale) / 2) * 2);
  return { width: even(width), height: even(height) };
}
