export type Position = 'inline' | 'bottom';
export type LayoutChoice = { enabled: boolean; position: Position; bottom: number };
export const BOTTOM_SHARE = 0.36;
export function readChoice(raw: string | null, panel: boolean): LayoutChoice {
  const initial: LayoutChoice = { enabled: !panel, position: 'inline', bottom: BOTTOM_SHARE };
  try {
    const value = raw && JSON.parse(raw);
    if (!value || typeof value.enabled !== 'boolean') return initial;
    return {
      enabled: value.enabled,
      position: value.position === 'bottom' ? 'bottom' : 'inline',
      bottom: typeof value.bottom === 'number' && Number.isFinite(value.bottom) ? Math.min(0.9, Math.max(0.1, value.bottom)) : BOTTOM_SHARE,
    };
  } catch {
    return initial;
  }
}

// The middle pane absorbs each drag. On short windows scale the minimums together.
export function columnSizes(height: number, needs: number, topShare: number, bottomShare: number, docked: boolean, open: boolean) {
  const h = Math.max(0, height);
  const middle = open ? 160 : 40;
  const scale = Math.min(1, h / (96 + middle + (docked ? 128 : 0)));
  const topMin = 96 * scale,
    middleMin = middle * scale,
    bottomMin = docked ? 128 * scale : 0;
  const bottom = docked ? Math.max(bottomMin, Math.min(h - topMin - middleMin, h * bottomShare)) : 0;
  const topMax = Math.max(topMin, Math.min(needs, h - bottom - middleMin));
  const top = open ? Math.min(topMax, Math.max(topMin, topShare * h)) : topMax;
  return { top, topMin, topMax, middleMin, bottom, bottomMin, bottomMax: Math.max(bottomMin, h - top - middleMin) };
}

type Track = { id: string; name?: string; label: string; clips: readonly { element: string }[] };
export type TrackGroup<T> = { track?: Track; items: T[] };
export function trackGroups<T extends { id: string; start: number }>(tracks: readonly Track[] | null, items: T[], filtered: boolean): TrackGroup<T>[] {
  if (!tracks) return [{ items }];
  const remaining = new Map(items.map((item) => [item.id, item]));
  const groups: TrackGroup<T>[] = [];
  for (const track of tracks) {
    const found: T[] = [];
    for (const clip of track.clips) {
      const item = remaining.get(clip.element);
      if (item) {
        found.push(item);
        remaining.delete(item.id);
      }
    }
    if (found.length || !filtered) groups.push({ track, items: found.sort((a, b) => a.start - b.start) });
  }
  if (remaining.size) groups.push({ items: [...remaining.values()] });
  return groups;
}
