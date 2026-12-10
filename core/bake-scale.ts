// The sizes the preview's seconds may be baked at, as a share of the composition's: the size the preview is shown at,
// rounded up to one of these (studio/features/preview-quality.ts bakeScale), reduced by the chosen resolution. Few, so a
// window resized a little bakes nothing again.
export const BAKE_SCALES: readonly number[] = [1, 0.75, 0.5, 0.375, 0.25, 0.125, 0.0625];

// Resolution choices for a live code layer's drawing buffers, independent of the displayed size and export.
export const PREVIEW_SCALES = { full: 1, half: 0.5, quarter: 0.25, eighth: 0.125, sixteenth: 0.0625 } as const;
export const previewScaleOf = (s: unknown): number => (Object.values(PREVIEW_SCALES).some((scale) => scale === s) ? (s as number) : 1);

/** `s` if it is one of BAKE_SCALES, else 1. */
export const bakeScaleOf = (s: unknown): number => (BAKE_SCALES.includes(s as number) ? (s as number) : 1);

/** The smallest of BAKE_SCALES at least `share` (1 past the largest). */
export const bakeScaleFor = (share: number): number => [...BAKE_SCALES].reverse().find((s) => s >= share - 1e-6) ?? 1;
