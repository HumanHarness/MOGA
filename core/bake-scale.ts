// The sizes the preview's seconds may be baked at, as a share of the composition's: the size the preview is shown at,
// rounded up to one of these (studio/features/preview-quality.ts bakeScale), reduced by the chosen resolution. Few, so a
// window resized a little bakes nothing again.
// Above 1 for a preview shown larger than the composition (a 1080p film on a 4K or 5K screen): a frame baked at the
// composition's size and enlarged looks soft next to the live page, which draws at the screen's pixels.
export const BAKE_SCALES: readonly number[] = [2, 1.5, 1.25, 1, 0.75, 0.5, 0.375, 0.25, 0.125, 0.0625];
/** How much larger than its baked size a preview may show a frame before the bake follows (at most 2). */
export const ENLARGE_FROM = 1.15;

// Resolution choices for a live code layer's drawing buffers, independent of the displayed size and export.
export const PREVIEW_SCALES = { full: 1, half: 0.5, quarter: 0.25, eighth: 0.125, sixteenth: 0.0625 } as const;
export const previewScaleOf = (s: unknown): number => (Object.values(PREVIEW_SCALES).some((scale) => scale === s) ? (s as number) : 1);

/** `s` if it is one of BAKE_SCALES, else 1. */
export const bakeScaleOf = (s: unknown): number => (BAKE_SCALES.includes(s as number) ? (s as number) : 1);

/** Fit the whole composition (at most twice its size), apply the chosen resolution, then round up to a bake size. */
export function bakeScaleFor(shownShare: number, resolution = 1): number {
  const target = Math.min(2, shownShare) * resolution;
  return [...BAKE_SCALES].reverse().find((s) => s >= target - 1e-6) ?? 1;
}

/** Encoders need an even number of pixels on each side, including when a small composition is shown at 1/16. */
export function bakeSize(width: number, height: number, scale: number) {
  const even = (n: number) => Math.max(2, Math.round((n * scale) / 2) * 2);
  return { width: even(width), height: even(height) };
}
