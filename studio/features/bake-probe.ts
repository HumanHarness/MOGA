// Which seconds the bake op's probe (ops/registry/bake.ts) finds too heavy to play live, before they play
// (studio/features/bake-preview.ts). The probe times one frame of each second in moga-capture: a full-size snapshot
// that WebKit paints on the CPU, so it costs far more than the same frame playing in the preview, and the two hardly
// follow each other. Measured on a MacBook Air M3 (moga-promo, full motion blur, nothing baked; PR #645): the probe
// took 9–800 ms a frame, and every second it timed under about 800 ms played at 54–60 fps live, while the seconds that
// did play slowly took it 17–47 ms. The old rule (the lightest + one frame time, 26 ms at 60 fps) marked 51 of 95
// seconds heavy, 40 of them wrongly, and 等烘焙 stopped before each. So only a frame that takes a second longer than the
// lightest counts: a second WebKit cannot draw even once a second. Slower seconds the probe misses are found as they
// play (bake-buffer.ts stallAt, bake-preview.ts heardPace).

/** How much longer than the lightest frame probed a frame must take for its second to count as heavy (ms). */
export const HEAVY_MS = 1000;

/** The seconds of a probe (ms per second) that are heavy: more than HEAVY_MS over the lightest frame probed so far
 * (`lightest`, from earlier batches) or in this one, which is what a frame costs the capture itself. */
export function heavySeconds(probe: Record<string, number> | null | undefined, lightest = Infinity): number[] {
  const ms = Object.entries(probe ?? {});
  const base = Math.min(lightest, ...ms.map(([, v]) => v));
  return ms.filter(([, v]) => v > base + HEAVY_MS).map(([s]) => Number(s));
}
