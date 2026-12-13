// Where the feedback bar gathers what was said (playbar-ticks.tsx), kept free of the UI so the rule is tested alone
// (test/said-clusters.test.ts): level of detail, as a map gathers close pins.

/** An icon's circle and a cluster's chip (px), and the least room between two icons (px). */
export const MARK = 24;
export const CHIP = 40;
export const GAP = 2;

/** Icons closer than they fit side by side, as one cluster (level of detail, as a map gathers close pins): left to
 * right, each joins the cluster before it when its icon would overlap that cluster's chip, which then sits at their
 * middle. `x` is each one's moment on the row, so a narrower window of the bar (zoomed in) spreads them apart again.
 * Stretches are not part of it: their bars may overlap. */
export function clusters<T>(all: readonly T[], x: (it: T) => number): { x: number; items: T[] }[] {
  const out: { x: number; items: T[]; sum: number }[] = [];
  for (const it of [...all].sort((a, b) => x(a) - x(b))) {
    const last = out[out.length - 1];
    const half = last && (last.items.length > 1 ? CHIP : MARK) / 2;
    if (last && x(it) - MARK / 2 < last.x + half + GAP) {
      last.items.push(it);
      last.sum += x(it);
      last.x = last.sum / last.items.length;
    } else out.push({ x: x(it), items: [it], sum: x(it) });
  }
  return out.map(({ x: at, items }) => ({ x: at, items }));
}
