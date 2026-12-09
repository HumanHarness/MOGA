// The sizes the preview's seconds may be baked at, as a share of the composition's: the size the preview is shown at,
// rounded up to one of these (studio/features/preview-quality.ts bakeScale), halved again at half resolution. Few, so a
// window resized a little bakes nothing again.
export const BAKE_SCALES: readonly number[] = [1, 0.75, 0.5, 0.375, 0.25];

/** `s` if it is one of BAKE_SCALES, else 1. */
export const bakeScaleOf = (s: unknown): number => (BAKE_SCALES.includes(s as number) ? (s as number) : 1);

/** The smallest of BAKE_SCALES at least `share` (1 past the largest). */
export const bakeScaleFor = (share: number): number => [...BAKE_SCALES].reverse().find((s) => s >= share - 1e-6) ?? 1;
